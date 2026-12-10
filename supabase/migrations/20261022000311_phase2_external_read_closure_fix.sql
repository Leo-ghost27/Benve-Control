-- Corrects 20261022000310: a blanket internal-only policy on icfr_changes hid change disclosures that belong to an
-- APPROVED certification, which 20261022000160 deliberately lets external auditors read. Drop it; the 000160 policy
-- (approved certification only) remains the single rule for that table. Idempotent.
begin;
do $$
begin
  if to_regclass('public.icfr_changes') is not null then
    drop policy if exists "p2 internal only raw" on public.icfr_changes;
  end if;
end $$;
commit;
