-- Phase 3 / Module 4 foundation: safe Stripe state handling and entitlements. NOTHING here charges anyone.
--
-- * billing_webhook_events: one row per Stripe event id (dedupe, retry, failure visibility). Only the service role writes.
-- * p3_billing_apply_subscription: applies a subscription state ONLY if it is not older than what is stored (stale events
--   cannot overwrite newer state). The state comes from Stripe's subscription object, never from a checkout redirect.
-- * p3_entitlement: what a workspace may do, from its stored billing state. A workspace whose billing was never activated is
--   unaffected (creating a workspace never charges or restricts anyone). Retained records stay readable and downloadable in
--   EVERY state; only new writes are blocked in read-only.
--   Policy parameters (need owner approval): past-due grace = 7 days; after cancellation the workspace is read-only.
-- * p3_billing_activate: explicit operator action that marks a workspace as billed. It does not create a subscription.
begin;

alter table public.organization_billing
  add column if not exists billing_activated boolean not null default false,
  add column if not exists price_id text,
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists last_event_created timestamptz,
  add column if not exists past_due_since timestamptz;

create table if not exists public.billing_webhook_events (
  stripe_event_id text primary key,
  event_type text not null,
  stripe_created timestamptz not null,
  organization_id uuid references public.organizations(id) on delete set null,
  status text not null default 'received',
  attempts integer not null default 1,
  error text,
  object_ref text,
  received_at timestamptz not null default now(),
  last_attempt_at timestamptz not null default now(),
  processed_at timestamptz,
  constraint billing_event_status check (status in ('received','processed','ignored','failed'))
);
create index if not exists idx_billing_events_status on public.billing_webhook_events (status, received_at desc);
alter table public.billing_webhook_events enable row level security;
drop policy if exists "p3 billing events admin read" on public.billing_webhook_events;
create policy "p3 billing events admin read" on public.billing_webhook_events for select using (public.is_platform_admin());

create or replace function public.p3_billing_events_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then raise exception 'Billing events are written by the system only' using errcode = 'P0001'; end if;
  if tg_op = 'DELETE' then raise exception 'Billing events are retained' using errcode = 'P0001'; end if;
  return new;
end; $$;
drop trigger if exists billing_events_guard on public.billing_webhook_events;
create trigger billing_events_guard before insert or update or delete on public.billing_webhook_events for each row execute function public.p3_billing_events_guard();

-- Claim an event. 'new' = process it; 'duplicate' = already handled, answer 200; 'in_progress' = another delivery is running, ask Stripe
-- to retry; 'retry' = a previous attempt failed (or stalled for 5+ minutes), process again.
create or replace function public.p3_billing_claim_event(p_event_id text, p_type text, p_created timestamptz, p_object_ref text)
returns text language plpgsql security definer set search_path = public as $$
declare e public.billing_webhook_events%rowtype;
begin
  insert into public.billing_webhook_events (stripe_event_id, event_type, stripe_created, object_ref)
  values (p_event_id, left(p_type, 80), p_created, left(p_object_ref, 80)) on conflict (stripe_event_id) do nothing;
  if found then return 'new'; end if;
  select * into e from public.billing_webhook_events where stripe_event_id = p_event_id for update;
  if e.status in ('processed','ignored') then return 'duplicate'; end if;
  if e.status = 'received' and e.last_attempt_at > now() - interval '5 minutes' then return 'in_progress'; end if;
  update public.billing_webhook_events set status = 'received', attempts = attempts + 1, last_attempt_at = now(), error = null where stripe_event_id = p_event_id;
  return 'retry';
end; $$;

create or replace function public.p3_billing_finish_event(p_event_id text, p_status text, p_org uuid, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('processed','ignored','failed') then raise exception 'bad status'; end if;
  update public.billing_webhook_events set status = p_status, organization_id = coalesce(p_org, organization_id), error = left(p_error, 500),
         processed_at = case when p_status = 'failed' then null else now() end, last_attempt_at = now()
   where stripe_event_id = p_event_id;
end; $$;

create or replace function public.p3_billing_org_for_customer(p_customer text, p_subscription text)
returns uuid language sql stable security definer set search_path = public as $$
  select organization_id from public.organization_billing
   where (p_subscription is not null and stripe_subscription_id = p_subscription) or (p_customer is not null and stripe_customer_id = p_customer)
   order by (stripe_subscription_id = p_subscription) desc nulls last limit 1;
$$;

create or replace function public.p3_billing_apply_subscription(
  p_event_created timestamptz, p_org uuid, p_customer text, p_subscription text, p_status text, p_plan text, p_price_id text,
  p_period_end date, p_trial_end date, p_cancel_at_period_end boolean)
returns text language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if p_status not in ('none','trialing','active','past_due','canceled') then raise exception 'unknown billing status %', p_status; end if;
  if not exists (select 1 from public.organizations where id = p_org) then return 'unknown_org'; end if;
  insert into public.organization_billing (organization_id, stripe_customer_id, stripe_subscription_id, plan, price_id, billing_status, trial_end, current_period_end,
                                           cancel_at_period_end, last_event_created, billing_activated, past_due_since, updated_at)
  values (p_org, p_customer, p_subscription, p_plan, p_price_id, p_status, p_trial_end, p_period_end, coalesce(p_cancel_at_period_end, false), p_event_created, true,
          case when p_status = 'past_due' then now() end, now())
  on conflict (organization_id) do update set
    stripe_customer_id = excluded.stripe_customer_id, stripe_subscription_id = excluded.stripe_subscription_id,
    plan = coalesce(excluded.plan, organization_billing.plan), price_id = coalesce(excluded.price_id, organization_billing.price_id),
    billing_status = excluded.billing_status, trial_end = excluded.trial_end, current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end, last_event_created = excluded.last_event_created, billing_activated = true,
    past_due_since = case when excluded.billing_status = 'past_due' then coalesce(organization_billing.past_due_since, now()) else null end,
    updated_at = now()
  where organization_billing.last_event_created is null or organization_billing.last_event_created <= excluded.last_event_created;
  get diagnostics n = row_count;
  if n = 0 then return 'stale'; end if;
  perform public.p3_platform_log('billing_state_applied', 'organization_billing', p_org, jsonb_build_object('status', p_status, 'plan', p_plan));
  return 'applied';
end; $$;

-- The single definition of "what may this workspace do". Internal: no caller check (used by the write guard and the public wrapper).
create or replace function public.p3_entitlement_core(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b public.organization_billing%rowtype; v_grace constant interval := interval '7 days'; v_state text; v_access text := 'full'; v_reason text;
begin
  select * into b from public.organization_billing where organization_id = p_org;
  if not found or not b.billing_activated then
    return jsonb_build_object('access', 'full', 'state', 'not_billed', 'reason', 'Billing has not been activated for this workspace.', 'billing_status', coalesce(b.billing_status, 'none'));
  end if;
  v_state := b.billing_status;
  if v_state in ('active','trialing') then v_reason := 'Subscription is ' || v_state || '.';
  elsif v_state = 'none' then v_reason := 'Billing is activated and no subscription has started yet; access stays open until the first subscription.';
  elsif v_state = 'past_due' then
    if coalesce(b.past_due_since, now()) + v_grace > now() then v_reason := 'Payment is past due; full access continues during the grace period.';
    else v_access := 'read_only'; v_reason := 'Payment has been past due beyond the grace period; the workspace is read-only until payment is resolved.'; end if;
  else v_access := 'read_only'; v_reason := 'The subscription has ended; the workspace is read-only. Records stay readable and downloadable.'; end if;
  return jsonb_build_object('access', v_access, 'state', v_state, 'reason', v_reason, 'billing_status', b.billing_status, 'plan', b.plan,
    'current_period_end', b.current_period_end, 'trial_end', b.trial_end, 'cancel_at_period_end', b.cancel_at_period_end,
    'grace_ends_at', case when v_state = 'past_due' then coalesce(b.past_due_since, now()) + v_grace end);
end; $$;

-- What may this workspace do? Readable by its members (and platform administrators).
create or replace function public.p3_entitlement(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.is_org_member(p_org) or public.is_platform_admin()) then raise exception 'Not permitted' using errcode = '42501'; end if;
  return public.p3_entitlement_core(p_org);
end; $$;

create or replace function public.p3_billing_activate(p_org uuid, p_plan text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'Not permitted' using errcode = '42501'; end if;
  if p_plan is not null and p_plan not in ('starter','growth','enterprise') then raise exception 'Unknown plan'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Workspace not found'; end if;
  insert into public.organization_billing (organization_id, plan, billing_activated, billing_status) values (p_org, p_plan, true, 'none')
  on conflict (organization_id) do update set billing_activated = true, plan = coalesce(p_plan, organization_billing.plan), updated_at = now();
  perform public.p3_platform_log('billing_activated', 'organization_billing', p_org, jsonb_build_object('plan', p_plan));
end; $$;

do $$
declare f text;
begin
  foreach f in array array['p3_billing_events_guard()', 'p3_billing_claim_event(text, text, timestamptz, text)', 'p3_billing_finish_event(text, text, uuid, text)',
                           'p3_billing_org_for_customer(text, text)', 'p3_entitlement_core(uuid)', 'p3_billing_apply_subscription(timestamptz, uuid, text, text, text, text, text, date, date, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['p3_entitlement(uuid)', 'p3_billing_activate(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
