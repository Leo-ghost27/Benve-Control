-- Phase 2 / Module 6: in-app notifications.
--
-- * Notifications are rows addressed to one user of one client. A user reads only their own, and only while
--   they are still a member of that client (revoking a member removes their access to old notifications too).
-- * Rows are created only by p2_notify, which refuses recipients who are not members of the client, so a
--   notification can never cross a tenant boundary. Messages carry references and statuses, never record contents.
-- * Delivery is in-app only. No email/SMS provider is connected; due-date reminders need a scheduler and are
--   not part of this migration.
-- * A failure to create a notification never blocks the underlying workflow (it raises a warning instead).
begin;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  record_type text,
  record_id uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint notifications_link_internal check (link is null or link like '/dashboard/%')
);
create index if not exists idx_notifications_user on public.notifications (user_id, organization_id, read_at, created_at desc);
alter table public.notifications enable row level security;

drop policy if exists "p2 notifications own select" on public.notifications;
create policy "p2 notifications own select" on public.notifications for select
  using (user_id = auth.uid() and public.is_org_member(organization_id));

-- Direct writes are not allowed for ordinary users (no insert/update/delete policy); this guard is defence in depth.
create or replace function public.p2_notifications_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    raise exception 'Notifications are created and marked read only through the notification functions' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and (new.organization_id, new.user_id, new.kind, new.title, new.body, new.link, new.record_type, new.record_id, new.created_at)
       is distinct from (old.organization_id, old.user_id, old.kind, old.title, old.body, old.link, old.record_type, old.record_id, old.created_at) then
    raise exception 'A notification cannot be edited' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end; $$;
drop trigger if exists notifications_guard on public.notifications;
create trigger notifications_guard before insert or update or delete on public.notifications for each row execute function public.p2_notifications_guard();

-- The only way a notification is created.
create or replace function public.p2_notify(p_org uuid, p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_rtype text, p_rid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user = auth.uid() then return; end if;      -- never notify the person who acted
  if not exists (select 1 from public.organization_members m where m.organization_id = p_org and m.user_id = p_user) then return; end if;
  insert into public.notifications (organization_id, user_id, kind, title, body, link, record_type, record_id)
  values (p_org, p_user, left(p_kind, 60), left(p_title, 160), left(p_body, 300),
          case when p_link like '/dashboard/%' then p_link else null end, p_rtype, p_rid);
exception when others then
  raise warning 'notification not created: %', sqlerrm;
end; $$;

create or replace function public.p2_notify_reviewers(p_org uuid, p_kind text, p_title text, p_body text, p_link text, p_rtype text, p_rid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select distinct ep.user_id from public.engagement_permissions ep
            join public.organization_members m on m.organization_id = ep.organization_id and m.user_id = ep.user_id
           where ep.organization_id = p_org and ep.permission = 'review.approve' and m.role::text not in ('external_auditor','viewer') loop
    perform public.p2_notify(p_org, u, p_kind, p_title, p_body, p_link, p_rtype, p_rid);
  end loop;
end; $$;

create or replace function public.p2_notify_roles(p_org uuid, p_roles text[], p_kind text, p_title text, p_body text, p_link text, p_rtype text, p_rid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select m.user_id from public.organization_members m where m.organization_id = p_org and m.role::text = any(p_roles) loop
    perform public.p2_notify(p_org, u, p_kind, p_title, p_body, p_link, p_rtype, p_rid);
  end loop;
end; $$;

create or replace function public.p2_notifications_mark_read(p_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end; $$;

-- ---- event triggers --------------------------------------------------------------------------------------
create or replace function public.p2_trg_notify_workpaper_review()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_what text := replace(new.record_type, '_', ' ');
begin
  if tg_op = 'INSERT' and new.status = 'submitted' then
    perform public.p2_notify_reviewers(new.organization_id, 'review_requested', 'Review requested', 'A ' || v_what || ' was submitted for your review.', '/dashboard/review-queue', 'workpaper_review', new.id);
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status in ('approved','returned') then
    perform public.p2_notify(new.organization_id, new.submitted_by, 'review_decided', 'Review ' || new.status, 'Your submitted ' || v_what || ' was ' || new.status || '.', '/dashboard/review-queue', 'workpaper_review', new.id);
  end if;
  return new;
end; $$;
drop trigger if exists workpaper_reviews_notify on public.workpaper_reviews;
create trigger workpaper_reviews_notify after insert or update on public.workpaper_reviews for each row execute function public.p2_trg_notify_workpaper_review();

create or replace function public.p2_trg_notify_report_pack()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_link text := '/dashboard/reports/' || new.id::text;
begin
  if tg_op = 'UPDATE' and old.status is distinct from new.status then
    if new.status = 'submitted' then
      perform public.p2_notify_reviewers(new.organization_id, 'report_review_requested', 'Report awaiting review', new.title || ' v' || new.version || ' was submitted for review.', v_link, 'report_pack', new.id);
    elsif new.status in ('approved','returned') then
      perform public.p2_notify(new.organization_id, new.submitted_by, 'report_decided', 'Report ' || new.status, new.title || ' v' || new.version || ' was ' || new.status || '.', v_link, 'report_pack', new.id);
      if new.generated_by is distinct from new.submitted_by then
        perform public.p2_notify(new.organization_id, new.generated_by, 'report_decided', 'Report ' || new.status, new.title || ' v' || new.version || ' was ' || new.status || '.', v_link, 'report_pack', new.id);
      end if;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.shared_with_external and not old.shared_with_external then
    perform public.p2_notify_roles(new.organization_id, array['external_auditor','viewer'], 'report_shared', 'A report was shared with you', new.title || ' v' || new.version || ' is available to read.', v_link, 'report_pack', new.id);
  end if;
  return new;
end; $$;
drop trigger if exists report_packs_notify on public.report_packs;
create trigger report_packs_notify after update on public.report_packs for each row execute function public.p2_trg_notify_report_pack();

create or replace function public.p2_trg_notify_itgc_impact()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform public.p2_notify(new.organization_id, new.assigned_to, 'impact_assigned', 'Impact assessment assigned', new.label || ' needs an impact assessment.', '/dashboard/itgc/impact', 'itgc_impact', new.id);
  end if;
  if tg_op = 'UPDATE' and old.status is distinct from new.status then
    if new.status = 'assessed' then
      perform public.p2_notify_reviewers(new.organization_id, 'impact_review_requested', 'Impact assessment awaiting review', new.label || ' has a proposed reliance conclusion.', '/dashboard/itgc/impact', 'itgc_impact', new.id);
    elsif new.status in ('approved','returned') then
      perform public.p2_notify(new.organization_id, new.assessed_by, 'impact_decided', 'Impact assessment ' || new.status, new.label || ' was ' || new.status || '.', '/dashboard/itgc/impact', 'itgc_impact', new.id);
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists itgc_impact_notify on public.itgc_impact_assessments;
create trigger itgc_impact_notify after insert or update on public.itgc_impact_assessments for each row execute function public.p2_trg_notify_itgc_impact();

create or replace function public.p2_trg_notify_follow_up()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_user_id is not null and (tg_op = 'INSERT' or new.owner_user_id is distinct from old.owner_user_id) then
    perform public.p2_notify(new.organization_id, new.owner_user_id, 'followup_assigned', 'Follow-up assigned to you', coalesce(new.followup_ref, 'A follow-up') || ' is assigned to you.', '/dashboard/ccm/follow-ups', 'follow_up', new.id);
  end if;
  return new;
end; $$;
drop trigger if exists follow_ups_notify on public.follow_ups;
create trigger follow_ups_notify after insert or update on public.follow_ups for each row execute function public.p2_trg_notify_follow_up();

create or replace function public.p2_trg_notify_ccm_alert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform public.p2_notify(new.organization_id, new.assigned_to, 'alert_assigned', 'Alert assigned to you', coalesce(new.exception_ref, 'An alert') || ' is assigned to you for investigation.', '/dashboard/ccm/exceptions', 'ccm_alert', new.id);
  end if;
  return new;
end; $$;
drop trigger if exists ccm_exceptions_notify on public.ccm_exceptions;
create trigger ccm_exceptions_notify after insert or update on public.ccm_exceptions for each row execute function public.p2_trg_notify_ccm_alert();

create or replace function public.p2_trg_notify_test_plan()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform public.p2_notify(new.organization_id, new.assigned_to, 'test_assigned', 'Test plan assigned to you', 'A test plan is assigned to you.', '/dashboard/test-plans/' || new.id::text, 'test_plan', new.id);
  end if;
  return new;
end; $$;
drop trigger if exists test_plans_notify on public.test_plans;
create trigger test_plans_notify after insert or update on public.test_plans for each row execute function public.p2_trg_notify_test_plan();

create or replace function public.p2_trg_notify_auditor_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.p2_notify_roles(new.organization_id, array['owner','admin','controller','cfo'], 'auditor_request_received', 'New auditor request', 'An auditor request was raised: ' || left(new.title, 80), '/dashboard/auditor-requests', 'auditor_request', new.id);
  end if;
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform public.p2_notify(new.organization_id, new.assigned_to, 'auditor_request_assigned', 'Auditor request assigned to you', left(new.title, 80), '/dashboard/auditor-requests', 'auditor_request', new.id);
  end if;
  if tg_op = 'UPDATE' and old.status is distinct from new.status and new.status = 'responded' then
    perform public.p2_notify(new.organization_id, new.requested_by, 'auditor_request_responded', 'Your request has a response', left(new.title, 80), '/dashboard/auditor-requests', 'auditor_request', new.id);
  end if;
  return new;
end; $$;
drop trigger if exists auditor_requests_notify on public.auditor_requests;
create trigger auditor_requests_notify after insert or update on public.auditor_requests for each row execute function public.p2_trg_notify_auditor_request();

do $$
declare f text;
begin
  foreach f in array array['p2_notifications_guard()', 'p2_notify(uuid, uuid, text, text, text, text, text, uuid)',
      'p2_notify_reviewers(uuid, text, text, text, text, text, uuid)', 'p2_notify_roles(uuid, text[], text, text, text, text, text, uuid)',
      'p2_trg_notify_workpaper_review()', 'p2_trg_notify_report_pack()', 'p2_trg_notify_itgc_impact()', 'p2_trg_notify_follow_up()',
      'p2_trg_notify_ccm_alert()', 'p2_trg_notify_test_plan()', 'p2_trg_notify_auditor_request()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  revoke all on function public.p2_notifications_mark_read(uuid[]) from public, anon;
  grant execute on function public.p2_notifications_mark_read(uuid[]) to authenticated;
end $$;

commit;
