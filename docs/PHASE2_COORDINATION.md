# Phase 2 coordination (read before you start, update before you push)

Two Claude sessions work in this repo. This file is the shared source of truth so they do not collide.
Last updated by: session A (tenancy/review), Priority 2 core applied to live.

## Current state of `main`
- Phase 1 (Tasks 40-48) + Phase 2 Module 1 CCM, Module 2 Readiness, Module 3 Multi-entity/Group ICFR.
- Priority 1 (firm/client workspaces, invitations, team guards, archive/deletion requests, client scope
  sign-off, platform-admin lockout, Phase 1 audit triggers) is **applied to live** and merged.
- Priority 2 core (My Work, Review Queue, version-bound review, supersede-on-change, external shared view) is **applied to live**.
- External-auditor request/response workflow + `client_links` token lockdown are **applied to live**.
- External read limits (deficiencies/communications etc. only when approved/issued) are **applied to live**.
- DB suites on main: external read 6, auditor requests 11, review 18, tenancy 15, CCM 18, readiness 12, group 14 (run `python3 tests/db/run_*_tests.py`).
- NEW RULE for Session B tables: external_auditor/viewer have NO raw access to test_plans/test_steps/evidence/populations/sample_items
  (restrictive policy `p2 raw access internal only`). Serve them via `p2_shared_*` functions; never expose `auditor_notes`.
- Review of other record types: `workpaper_reviews.record_type` is currently only 'test_plan'; extend its check + `p2_*_hash` + invalidate triggers if ITGC/Reports need version-bound approval (coordinate with A).

## Live Supabase migration ledger (project vubcwckjhmssaideznua)
Append a row whenever you apply a migration to live. Repo file names must sort in this same order.
| live version | repo file | by |
|---|---|---|
| 20261021104459 | 20261019000001_phase2_foundation_and_ccm.sql | A |
| 20261021104724 | 20261019000002_phase2_harden_functions.sql | A |
| 20261021205520 | 20261020000001_phase2_readiness.sql | A |
| 20261023095605 | 20261021000001_phase2_group_icfr.sql | B |
| 20261024081832 | 20261021000010_phase2_tenancy_and_scope.sql | A |
| 20261024082002 | 20261021000011_phase2_platform_access_and_audit.sql | A |
| 20261025091231 | 20261022000100_phase2_review_workflow.sql | A |
| 20261025091245 | 20261022000110_phase2_external_shared_access.sql | A |
| 20261025153341 | 20261022000120_phase2_client_links_and_profile_audit.sql | A |
| 20261025153405 | 20261022000130_phase2_auditor_requests.sql | A |
| 20261025153856 | 20261022000140_phase2_external_read_limits.sql | A |
| 20261027082545 | 20261022000150_phase2_deficiency_review.sql | A |
| 20261101082918 | 20261022000200_phase2_itgc.sql | B (applied by A) |
| 20261101083114 | 20261022000201_phase2_group_rollup_final_status.sql | B (applied by A) |
| 20261101083120 | 20261022000250_phase2_itgc_review_alignment.sql | A |
| 20261101090412 | 20261022000300_phase2_reports.sql | B |
| 20261209192358 | 20261022000160_phase2_external_read_limits_2.sql | A |

## Lanes
**Session A (tenancy / review workflow): Priority 1, 2, 4**
- Done: Priority 1.
- Done: My Work, assigned tests + due dates, version-bound review/approval, comments, external shared view.
- Next: still-open external reads (aggregation_groups, icfr_changes); deficiency review is not version-bound
  (review_status is a free field); extend workpaper_reviews to deficiencies; browser verification; navigation map (Processes, Risks, Formal exceptions, Population assessments, Sample plans,
  Remediation, Review queue, Audit trail); audit trigger for `client_profiles`.
- Owns: `src/lib/actions/{workspaces,team,scopes}.ts`, `src/components/workspace/*`, `src/app/dashboard/settings/*`,
  `src/app/dashboard/scope/*`, `src/app/accept-invite/*`, `src/lib/supabase/org.ts`, `src/middleware.ts`.

**Session B (Phase 2 modules): Priority 3 remainder**
- Done: Modules 1-3.
- Next: Module 4 ITGC (system -> map ITGC/automated controls -> dependencies -> test via the EXISTING
  testing engine -> evidence -> results -> route exceptions for review), Module 5 Reports (generated from
  real records with client, period, filters, generation date, draft/approved status; permissions on exports).
- Owns: `src/app/dashboard/{ccm,readiness,group-icfr,subsidiary-questionnaires,itgc,reports}/*`, their actions,
  `tests/db/run_{ccm,readiness,group,itgc,reports}_tests.py`.

## Rules for new tables/functions (both sessions)
1. Tenant key is `organization_id` = one client workspace. Never read across organizations.
2. Use `p2_has_role` / `p2_is_internal` / `p2_has_perm` for policies; attach `p2_audit` and `p2_assert_same_org` triggers.
3. Never write `organization_members` directly; use the `p2_*` team functions. No `is_platform_admin()` policies
   on any workpaper table. Approvals must reference an exact version/hash (see `p2_scope_hash` pattern).
4. Page/action context: `getOrgContext()` / `getPhase2Context()`; do not query memberships yourself.
   The active client is a cookie preference only; RLS is the authority.
5. Test with synthetic data only; add a `tests/db/run_*_tests.py` suite; do not claim a feature works without it.

## Anti-collision rules
- Work on your own branch (`session-a/...`, `session-b/...`). Merge to main only after: `git fetch`,
  rebase/merge main, all DB suites + `tsc` + `next lint` + `vitest` pass.
- Migration file names: Session A uses prefix `2026102A...` style numbering from `20261022000100` upward;
  Session B uses `20261022000200` upward. Never reuse a prefix. Check the ledger above first.
- Shared files (`tests/db/live_stubs.sql`, `src/lib/phase2/permissions.ts`, `src/components/dashboard/Sidebar.tsx`,
  `src/app/dashboard/layout.tsx`): append-only edits, mention them in the commit message, and pull right before pushing.
- Apply to live only after merging to main; add the ledger row in the same commit/PR as the file.
- Never push with `--force`.

## Session B notes — Module 4 ITGC (branch `session-b/itgc-reports`)
**Migrations on this branch, NOT yet applied to live** (apply after merge to main; ledger rows to be added then):
| repo file | what |
|---|---|
| 20261022000200_phase2_itgc.sql | ITGC systems/controls/automated controls extended; `control_system_dependencies`; versioned, hash-approved `automated_control_configurations`; `itgc_exceptions` routed from `test_steps`; `p2_itgc_coverage()` |
| 20261022000201_phase2_group_rollup_final_status.sql | Fix: Module 3 roll-up counted test plans as complete using `'complete'`; production uses `'final'` |

**Deliberate deviation from rule 2:** the ITGC tables use their own `p2_itgc_same_org()` instead of `p2_assert_same_org()`.
`p2_assert_same_org` is redefined in full by each migration that needs new reference columns, so a later migration can silently
drop an earlier module's columns. The ITGC guard is local to Module 4. Audit triggers use the standard `<table>_p2_audit` names and `p2_audit`.
If you prefer one shared function, say so and it can be consolidated in a single migration that lists every column.

**Finding for Session A:** production `test_steps.status` has a check constraint allowing only
`not_started | pass | exception | not_applicable`. `tests/db/run_review_tests.py` (and the base harness default) insert `'pending'`,
which production would reject. The stub for that constraint is intentionally left out of `live_stubs.sql` so your suite still runs;
worth fixing the tests to use `not_started`. Similarly `test_plans.status` is `not_started | in_progress | ready_for_review | final`.

**Behaviour to know:** a failed test step on a plan linked to an ITGC / automated control creates an `itgc_exceptions` row via a trigger
on `test_steps` (Phase 1 recording is unchanged). `p2_decide_config` approves a configuration only against the exact content hash reviewed.

## Session A note — ITGC alignment (cross-cutting rule)
- Approving ANY conclusion/review needs explicit `review.approve` (`p2_can_review`), never a role alone; separate review follows
  `engagement_review_settings` (default required). `20261022000250_phase2_itgc_review_alignment.sql` replaces `p2_decide_config` accordingly
  (it sorts after B's 200/201 on purpose; numbering 250 is reserved for this alignment). ITGC exception triage stays role-based (management decision).
- Session B: pull main before your next push; `tests/db/run_itgc_tests.py` was updated (explicit authority granted in setup).

---

## Module 5: Reporting and governance packs (branch `session-b/module5-reports`)

**Status: built and DB-tested locally; NOT applied to the live Supabase project; NOT merged to main.**

Migration: `20261022000300_phase2_reports.sql` (idempotent; applied twice in the harness). Tables: `report_packs`.
Functions: `p2_report_compute`, `p2_report_generate/submit/decide/archive/share/log_export`, `p2_report_hash(_of)`,
eight section functions `p2_rpt_*`. Test stubs added to `tests/db/live_stubs.sql` (`evidence_requests`,
`remediation_tasks.root_cause/retest_result`): these are live-only objects, so confirm their live shape before applying.

Design: one compute path feeds both the live view and the immutable snapshot; each count carries its basis and the
exact records behind it; packs are SHA-256 hash-bound, versioned, and never edited (a correction is a new version);
approval needs explicit `review.approve` authority + separate reviewer (when configured) + the exact reviewed hash;
external auditors/viewers see a pack only when approved AND explicitly shared (rationale logged).

Routes: `/dashboard/reports` (live view, generate, list), `/dashboard/reports/[id]` (snapshot, workflow, history),
`/dashboard/reports/[id]/export` (CSV from the stored snapshot, export logged before release).

Tests: `tests/db/run_reports_tests.py` 25/25; `tests/unit/reports.test.ts` 8/8. All 10 DB suites pass together (142).

Known limits: ITGC inventory is point-in-time (not period-filtered); follow-up period scoping uses linked records
or creation date; evidence completeness measures only requirements documented in the system; retest counts record
presence of a retest result, not pass/fail; dependent-control impact assessments (Module 4) are not a separate record yet;
no scheduled/automatic pack generation; no notifications on pack events; `next build` not verified (sandbox cannot reach Google Fonts).

---

## Session B: Phase 2 completion items (merged to main)

Migrations (all applied to live project vubcwckjhmssaideznua and recorded in schema_migrations, verified by query):
- `20261022000310_phase2_external_read_closure.sql` (+ `...311` fix): restrictive internal-only SELECT on `audit_log`, `review_approvals`. (`icfr_changes` is governed solely by 000160: approved-certification only; an earlier draft overrode that and was removed.)
- `20261022000320_phase2_itgc_impact.sql`: `itgc_impact_assessments` (auto-flagged when an ITGC/automated-control exception is raised;
  preparer proposes a reliance conclusion, a reviewer with explicit `review.approve` approves the exact hash-bound version; reopen needs
  rationale; writes only via `p2_itgc_impact_*`). Report functions `p2_rpt_itgc` / `p2_rpt_backlog` extended.
- `20261022000330_phase2_notifications.sql`: `notifications` (own rows only, member-checked, no cross-tenant delivery, in-app only) with
  event triggers for reviews, report packs, impact assessments, follow-ups, CCM alerts, test plans, auditor requests.

UI: `/dashboard/itgc/impact`, `/dashboard/notifications`, bell in the top bar, extra assigned work on My Work.
Tests: `run_impact_notifications_tests.py` 18/18, `run_external_closure_tests.py` 4/4.
Not built: scheduled report generation, email delivery, automatic due-date reminders (need a scheduler / mail provider).

## Status (end of Phase 2 build)
- Modules 1-5, Priority 1-2 and the external-read rules are applied to live and tested at the database level (eleven suites: `tests/db/run_*_tests.py`).
- External roles (external_auditor/viewer): no raw access to workpapers/evidence/ITGC/report packs; they see only approved/issued/shared material. Intentionally open (auditor hub): walkthroughs, evidence_requests, audit_communications, access_settings.
- NOT verified: browser behavior (see docs/BROWSER_PASS.md), dashboard totals vs records outside Module 5, Vercel env (SUPABASE_SERVICE_ROLE_KEY, Stripe keys).
