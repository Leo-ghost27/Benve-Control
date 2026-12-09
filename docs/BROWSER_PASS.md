# Browser pass (needs real signed-in sessions: run once per role, record anything that differs)

Use two client workspaces (A and B) and these accounts (GitHub sign-in; the invited email must match the GitHub email):
**Owner (you)**, **Staff auditor** (internal_auditor), **CPA** (adviser + "can approve reviews"), **Client CFO** (cfo), **External auditor**, **Viewer**.
Use synthetic names only. Expected result in *italics*.

1. **Firm and clients (Owner).** Settings → Organization → Convert to firm. Settings → Client access → add client A and B. *Header selector lists both; switching changes the data shown.*
2. **Invite/accept.** Settings → Team → invite each account to client A (CPA, staff, CFO, external, viewer). Open each link in a private window signed in as that person. *Accept works once; second use and wrong-email both refuse.*
3. **Isolation.** As a user who is only in client A, paste a client B URL (e.g. /dashboard/test-plans/<B id>). *Not found / empty, never B's data.*
4. **Test plan review.** Staff: create plan + step, assign to self, Submit for review. CPA (no approve authority yet): *cannot approve*. Owner: Settings → Team → grant CPA "can approve reviews". Staff tries to approve own: *refused*. CPA approves: *Final*. Staff edits a step: *approval withdrawn, back to In progress*.
5. **Deficiency review.** Create a deficiency with draft classification + rationale, submit, return with a comment, resubmit, approve as CPA. *External auditor sees it only after approval.*
6. **External auditor.** Sign in. *Sees only Shared Workpapers, approved items, auditor requests; no private notes; cannot open raw test plans.*
7. **Auditor request.** External raises request; staff/CFO responds; external closes with their own conclusion. *Management cannot close; an internal note is invisible to the external auditor.*
8. **Scope sign-off.** Staff drafts scope and submits; CFO approves exact version; Staff edits an approved scope: *locked*; CFO reopens with reason.
9. **ITGC.** Add system, ITGC control, automated control; submit a configuration with evidence + conclusion; CPA approves. A failed test step: *appears as an ITGC exception*; CFO raises a deficiency.
10. **Reports (Module 5).** Staff generates a pack; submits; CPA approves; Owner shares with the external auditor with a reason; external exports. *Export is logged; unshared/draft packs invisible to external; a viewer sees only shared approved packs.*
11. **Archive/deletion (Owner, a throwaway client).** Archive needs the exact client name. Request deletion: *a second admin must approve; blocked while retention/legal hold applies; nothing is deleted.*
12. **Dashboard totals.** Compare dashboard counts to the lists they link to (controls, deficiencies, tests, exceptions). *They must match; note any mismatch with the page and numbers.*

Report issues as: role, page URL, what you did, what you expected, what happened (screenshot).
