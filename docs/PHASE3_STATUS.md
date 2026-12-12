# Phase 3 status (living document)

Last updated with commit on `main`. Statuses: **Done+tested**, **Built, untested in a browser**, **Blocked**, **Not started**.
"Tested" means automated tests I ran against a local Postgres copy or the live database inside rolled-back transactions. Nothing below has been
checked in a browser, on Vercel, or with a real Stripe or email account.

## Gap matrix (inspection results)

| Area | What exists | Gap | Status |
|---|---|---|---|
| Public site | Landing, pricing, demos, login | Copy overclaimed ("OCC readiness", "continuous monitoring", "priority support"); sample ledger unlabelled | Corrected; guard test added |
| News + ribbon | none | whole module | Built: migration `20261023000100_phase3_public_site.sql` (live), `/news`, `/news/[slug]`, ribbon, `/admin/news` (draft/preview/publish/unpublish/archive, ribbon order and expiry). DB tests 15/15 |
| Contact/demo | none | whole module | Built: `/contact`, spam controls (honeypot, minimum fill time, per-IP and per-email limits), `/admin/inquiries`. **Requests are stored only; no email is sent (no provider)** |
| Policy pages | none | `/privacy`, `/terms` | Placeholders that say "not published". **Owner must supply text.** |
| Pricing | hard-coded $499/$1,299/$2,499 | prices unapproved, not tied to Stripe | Moved to `src/lib/billing/plans.ts`, shown as *indicative*; CTA goes to the contact form. **Owner must confirm prices** |
| Signup / login | GitHub OAuth only | No email+password, verification, password reset | **Blocked:** needs owner decision and Supabase Auth provider/SMTP configuration |
| Invitations | hashed, single-use, 7-day, email-bound tokens (Phase 2) | no email delivery; link is copied by hand | Partly done |
| Operator console | `/admin` (orgs, contracts, billing view); firm→client register, add client, deletion requests in settings | needs review against Module 3 list | Not started this phase |
| Stripe | checkout route, webhook route, `organization_billing` (0 rows live) | Was: no event-ID dedupe, no stale-event guard, `active` on checkout completion, no portal, no entitlements, second subscription possible, price IDs undocumented | **Hardened (see below). Paid subscriptions stay OFF (`BILLING_ENABLED`) until the billing-unit decision.** |
| Email | none | any provider | **Blocked** |
| Ops / recovery | none documented | backups, restore, rollback, monitoring | Not started |
| Security hygiene | hard-coded platform-admin email inside migration `20260907080324` | document / move to an admin-managed table | Noted |

## Decisions needed from the owner
1. **Billing unit.** Charge per client workspace, per firm account, or something else? The existing code charges per organization (workspace) implicitly, but no document approves that, and a firm that serves many clients could be charged once per client. Paid subscriptions stay disabled until this is answered.
2. **Prices and trial policy.** Approve plan prices (and whether a trial exists and how long) and supply the Stripe test-mode price IDs.
3. **Sign-in methods.** Keep GitHub-only, or add email + password (requires enabling Supabase Auth email provider and a mail sender)? MFA depends on the same configuration.
4. **Email provider** for contact notifications, invitations and verification.
5. **Privacy policy and terms** text.

## Release matrix (grows as modules are built)

| Feature | Implemented | Tested | Environment | Evidence | Remaining issue |
|---|---|---|---|---|---|
| News CRUD + status workflow | Yes | DB 15/15 | Live DB, local tests | `tests/db/run_public_site_tests.py`, live rolled-back anon smoke test | Not browser-tested |
| Public ribbon with pause/step controls | Yes | Unit guard only | Not deployed-checked | `tests/unit/public-claims.test.ts` | Keyboard/screen-reader pass pending |
| Contact form + spam/rate limits | Yes | DB tests; live anon submit (rolled back) | Live DB | same | No email notification; no CAPTCHA |
| Public copy accuracy | Yes | Unit guard | n/a | `public-claims.test.ts` | Owner review of wording |
| Stripe billing | Existing minimal code only | No | n/a | n/a | See gap matrix |


## Billing foundation (built; migrations `20261023000200` and `...210` written and tested locally, NOT yet applied to live)

What changed (no charging is possible without `BILLING_ENABLED=true` plus your Stripe keys and price IDs):
- Webhook: signature verified on the raw body; every event id is claimed once (`billing_webhook_events`); duplicates acknowledged; in-flight deliveries get 409; failures recorded and answered 500 so Stripe retries; unattributable events recorded as ignored.
- Paid access comes only from Stripe's subscription object. "Checkout completed" never grants access by itself; an `incomplete` subscription grants nothing.
- Stale protection: a database function refuses any state older than the stored one.
- Entitlements (`p3_entitlement`): never-billed workspaces are unaffected; active/trialing full; past due = full for a **7-day grace** then read-only; cancelled = read-only. Records stay readable and downloadable in every state. Enforced in the database for ordinary signed-in writes (53 tables in the test database) and in the app's action gate. **Not covered:** privileged database workflow functions called directly with a user session (the app's actions check first).
- Operator console `/admin/billing`: failed/recent webhook events, explicit "activate billing" (creates no subscription), reconcile-from-Stripe repair.
- Customer portal route (`/api/stripe/portal`): owner/admin of the signed-in workspace only; customer is read from that workspace's own record.

Tests: `tests/db/run_billing_tests.py` 16/16; `tests/unit/stripe-events.test.ts` and billing guards (52 unit tests total).
**Not tested:** anything against real Stripe (checkout, portal, real webhook delivery, trial lifecycle, real renewals/failures). Those need your Stripe test-mode keys and a registered webhook endpoint.

Owner decisions this depends on: billing unit; whether 7 days grace and read-only-after-cancellation are right; trial policy; prices.
