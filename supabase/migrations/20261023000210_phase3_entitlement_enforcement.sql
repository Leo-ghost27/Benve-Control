-- Phase 3 / Module 4: enforce the entitlement policy on writes, in the database.
--
-- When a workspace is read-only (subscription ended, or payment past due beyond the grace period), ordinary signed-in users cannot
-- INSERT or UPDATE workspace records. Reading and downloading is never blocked. Deletes are not affected (they are already restricted).
-- Exempt: membership, invitations, billing, notifications, audit and retention tables, so access can still be revoked and the
-- workspace can still be recovered by paying.
-- Known limit: SECURITY DEFINER workflow functions (e.g. report generation) run as their owner and are not covered by this guard;
-- the app's server actions check the entitlement before calling them (src/lib/phase2/action-utils.ts).
begin;

-- Boolean only, and only truthful for workspaces the caller belongs to (so it cannot be used to probe other clients' billing state).
create or replace function public.p3_org_read_only(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.is_org_member(p_org) and (public.p3_entitlement_core(p_org)->>'access') = 'read_only', false);
$$;

create or replace function public.p3_write_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and public.p3_org_read_only(new.organization_id) then
    raise exception 'This workspace is read-only because its subscription has ended or payment is overdue. Your records stay readable and downloadable.'
      using errcode = 'P0001';
  end if;
  return new;
end; $$;

do $$
declare t record; excluded text[] := array['organization_members','org_invitations','organization_billing','billing_webhook_events','notifications','audit_log',
  'deletion_requests','org_retention_settings','engagement_permissions','engagement_review_settings','contracts','client_links','platform_events'];
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
             join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
            where n.nspname = 'public' and c.relkind = 'r' and not (c.relname = any(excluded)) loop
    execute format('drop trigger if exists p3_write_guard on public.%I', t.relname);
    execute format('create trigger p3_write_guard before insert or update on public.%I for each row execute function public.p3_write_guard()', t.relname);
  end loop;
end $$;

revoke all on function public.p3_write_guard() from public, anon, authenticated;
revoke all on function public.p3_org_read_only(uuid) from public, anon;
grant execute on function public.p3_org_read_only(uuid) to authenticated;

commit;
