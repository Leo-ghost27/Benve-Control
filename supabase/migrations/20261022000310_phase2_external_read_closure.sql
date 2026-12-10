-- Phase 2 / security: close raw reads that external auditors and viewers still had.
--
-- Phase 1 policies let every member of a client read these tables. For external roles that exposes:
--   audit_log        every audit event, including internal actions, review decisions and report events
--   review_approvals reviewer comments
-- A RESTRICTIVE policy is ANDed with the existing permissive ones, so internal roles keep exactly the access
-- they have today and external roles lose raw access. Externals continue to see approved, shared and issued
-- records through the dedicated shared-access functions and policies.
--
-- icfr_changes, icfr_reports, certifications and sub_certifications are handled by 20261022000160 (external auditors see
-- only approved certifications and what hangs off them). An earlier draft of this file also applied a blanket
-- internal-only policy to icfr_changes; that contradicted 000160 and is removed by 20261022000311.
begin;

do $$
declare t text;
begin
  foreach t in array array['audit_log', 'review_approvals'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "p2 internal only raw" on public.%I', t);
      execute format('create policy "p2 internal only raw" on public.%I as restrictive for select using (public.p2_is_internal(organization_id))', t);
    end if;
  end loop;
end $$;

commit;
