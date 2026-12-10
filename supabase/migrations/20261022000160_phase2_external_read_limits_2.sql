-- ============================================================================
-- Phase 2: close the remaining external-read gaps on management's ICFR deliverables.
--
-- Before: any workspace member (including external_auditor / viewer) could SELECT draft
-- ICFR reports, draft certifications, sub-certification status and ICFR change disclosures.
-- Now (RESTRICTIVE select policies; internal roles unaffected; service role bypasses RLS):
--   icfr_reports      -> external roles see status = 'approved' only
--   certifications    -> external roles see status = 'approved' only
--   sub_certifications-> only for an approved certification
--   icfr_changes      -> only for an approved certification
-- Deliberately left open (the shared auditor hub): walkthroughs, evidence_requests,
-- audit_communications, access_settings. (access_settings holds app-level visibility
-- preferences; they are not enforced by the database.)
-- Idempotent.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.icfr_reports') is not null then
    drop policy if exists "p2 external sees approved only" on public.icfr_reports;
    create policy "p2 external sees approved only" on public.icfr_reports as restrictive for select
      using (public.p2_is_internal(organization_id) or status = 'approved');
  end if;
  if to_regclass('public.certifications') is not null then
    drop policy if exists "p2 external sees approved only" on public.certifications;
    create policy "p2 external sees approved only" on public.certifications as restrictive for select
      using (public.p2_is_internal(organization_id) or status = 'approved');
  end if;
  if to_regclass('public.sub_certifications') is not null then
    drop policy if exists "p2 external sees approved only" on public.sub_certifications;
    create policy "p2 external sees approved only" on public.sub_certifications as restrictive for select
      using (public.p2_is_internal(organization_id) or exists
             (select 1 from public.certifications c where c.id = certification_id and c.status = 'approved'));
  end if;
  if to_regclass('public.icfr_changes') is not null then
    drop policy if exists "p2 external sees approved only" on public.icfr_changes;
    create policy "p2 external sees approved only" on public.icfr_changes as restrictive for select
      using (public.p2_is_internal(organization_id) or exists
             (select 1 from public.certifications c where c.id = certification_id and c.status = 'approved'));
  end if;
end $$;

commit;
