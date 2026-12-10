"""Module 4 completion (ITGC impact assessments) and Module 6 (in-app notifications) DB acceptance tests.
Run: python3 tests/db/run_impact_notifications_tests.py
Seed rows use the superuser (the ITGC engine is covered by run_itgc_tests.py); everything under test is exercised
with ordinary authenticated credentials."""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from common import *

S = {}
SECRET = "SECRET-DETAIL-MUST-NOT-LEAK"

def notes(user): as_user(user); r = q("select kind, title, body, link from notifications order by created_at, kind"); as_super(); return r
def kinds(user): return [r[0] for r in notes(user)]

# ---- seed: system, change ITGC, automated control that depends on it, two financial controls relying on the system
S["fc"], S["fc2"], S["sys"], S["chg"], S["auto"] = uid(), uid(), uid(), uid(), uid()
run("insert into controls(id,organization_id,code,name,title) values (%s,%s,'FC-1','n','Journal approval'),(%s,%s,'FC-2','n','Bank rec')", (S["fc"], orgA, S["fc2"], orgA))
run("insert into itgc_systems(id,organization_id,name,system_type,financial_reporting_relevance) values (%s,%s,'ERP','erp','high')", (S["sys"], orgA))
run("insert into itgc_controls(id,organization_id,system_id,control_ref,category,description) values (%s,%s,%s,'ITGC-CM-1','change','Changes approved before release')", (S["chg"], orgA, S["sys"]))
run("insert into automated_controls(id,organization_id,system_id,control_ref,description,linked_sox_control_id,depends_on_itgc_id) values (%s,%s,%s,'AUTO-3WAY','Three-way match',%s,%s)", (S["auto"], orgA, S["sys"], S["fc"], S["chg"]))
run("insert into control_system_dependencies(organization_id,control_id,system_id,dependency_type) values (%s,%s,%s,'application_data'),(%s,%s,%s,'application_data')", (orgA, S["fc"], S["sys"], orgA, S["fc2"], S["sys"]))
# a different client with the same shape: must never be touched
sysB, ctlB2 = uid(), uid()
run("insert into controls(id,organization_id,code,name,title) values (%s,%s,'FCB-1','n','B control')", (ctlB2, orgB))
run("insert into itgc_systems(id,organization_id,name,system_type,financial_reporting_relevance) values (%s,%s,'B ERP','erp','high')", (sysB, orgB))
run("insert into control_system_dependencies(organization_id,control_id,system_id,dependency_type) values (%s,%s,%s,'application_data')", (orgB, ctlB2, sysB))
run("insert into engagement_permissions(organization_id,user_id,permission) values (%s,%s,'review.approve')", (orgA, users["adv"]))
run("update automated_controls set status='active' where id=%s", (S["auto"],))

@test("1. Raising an ITGC exception flags every dependent control as a pending task, concluding nothing")
def _():
    tp, ts = uid(), uid()
    run("insert into test_plans(id,organization_id,control_id,name,status) values (%s,%s,%s,'ITGC change test','in_progress')", (tp, orgA, ctlA))
    run("insert into test_steps(id,organization_id,test_plan_id,step_number,description) values (%s,%s,%s,1,'Inspect release approvals')", (ts, orgA, tp))
    S["ex"] = q("insert into itgc_exceptions(organization_id,itgc_control_id,test_plan_id,test_step_id,description,status) values (%s,%s,%s,%s,%s,'open') returning id", (orgA, S["chg"], tp, ts, SECRET))[0][0]
    rows = q("select affected_kind, label, status, proposed_conclusion, due_date, content_hash from itgc_impact_assessments where itgc_exception_id=%s order by label", (S["ex"],))
    assert len(rows) == 3, rows
    assert sorted(r[0] for r in rows) == ["automated_control", "control", "control"]
    assert all(r[2] == "pending" and r[3] is None and r[5] is None for r in rows)       # nothing concluded automatically
    assert all(r[4] is not None for r in rows)                                          # due date set
    assert q("select status from automated_controls where id=%s", (S["auto"],))[0][0] == "active"   # dependent control NOT auto-failed
    assert q("select count(*) from deficiencies where organization_id=%s", (orgA,))[0][0] >= 0

@test("2. No assessment is created for another client's controls; re-generating never duplicates")
def _():
    assert q("select count(*) from itgc_impact_assessments where organization_id=%s", (orgB,))[0][0] == 0
    S["ids"] = [r[0] for r in q("select id from itgc_impact_assessments where itgc_exception_id=%s order by label", (S["ex"],))]
    as_user("ia"); assert q("select p2_itgc_impact_generate(%s)", (S["ex"],))[0][0] == 0
    as_user("ext"); expect_fail("select p2_itgc_impact_generate(%s)", (S["ex"],), "not permitted")
    as_user("ia_b"); expect_fail("select p2_itgc_impact_generate(%s)", (S["ex"],), "not permitted")
    as_super(); assert q("select count(*) from itgc_impact_assessments where itgc_exception_id=%s", (S["ex"],))[0][0] == 3

@test("3. Impact assessments cannot be written directly by ordinary users")
def _():
    as_user("ia")
    expect_fail("insert into itgc_impact_assessments(organization_id,itgc_exception_id,affected_kind,control_id,label) values (%s,%s,'control',%s,'x')", (orgA, S["ex"], S["fc"]), "created when an exception is raised")
    for sql in ("update itgc_impact_assessments set status='approved'", "update itgc_impact_assessments set proposed_conclusion='no_impact'", "delete from itgc_impact_assessments"):
        try: cur.execute(sql); assert cur.rowcount == 0, "write not denied: " + sql
        except psycopg2.Error: pass
    as_super(); assert q("select count(*) from itgc_impact_assessments where status='pending'")[0][0] == 3

@test("4. Assignment: preparer roles only, assignee must be an internal member of this client")
def _():
    a = S["ids"][0]
    as_user("ext"); expect_fail("select p2_itgc_impact_assign(%s,%s,current_date+7)", (a, users["ia"]), "not permitted")
    as_user("view"); expect_fail("select p2_itgc_impact_assign(%s,%s,current_date+7)", (a, users["ia"]), "not permitted")
    as_user("ia"); expect_fail("select p2_itgc_impact_assign(%s,%s,current_date+7)", (a, users["ext"]), "internal member")
    expect_fail("select p2_itgc_impact_assign(%s,%s,current_date+7)", (a, users["ia_b"]), "internal member")
    run("select p2_itgc_impact_assign(%s,%s,current_date+7)", (a, users["ctrl"]))
    as_super(); assert q("select assigned_to from itgc_impact_assessments where id=%s", (a,))[0][0] == users["ctrl"]

@test("5. Assessment needs a valid conclusion and documented reasoning, and records a version hash")
def _():
    a = S["ids"][0]
    as_user("ext"); expect_fail("select p2_itgc_impact_assess(%s,'no_impact','Reasoning is documented here at length')", (a,), "not permitted")
    as_user("adv"); expect_fail("select p2_itgc_impact_assess(%s,'no_impact','Reasoning is documented here at length')", (a,), "not permitted")
    as_user("ia")
    expect_fail("select p2_itgc_impact_assess(%s,'looks_fine','Reasoning is documented here at length')", (a,), "reliance conclusion")
    expect_fail("select p2_itgc_impact_assess(%s,'no_impact','too short')", (a,), "reasoning")
    S["h"] = q("select p2_itgc_impact_assess(%s,'rely_with_additional_procedures','Release approvals were reperformed for the affected window; extra substantive testing planned.')", (a,))[0][0]
    as_super()
    st, conc, h = q("select status, proposed_conclusion, content_hash from itgc_impact_assessments where id=%s", (a,))[0]
    assert (st, conc) == ("assessed", "rely_with_additional_procedures") and h == S["h"] and len(h) == 64

@test("6. Approval needs explicit authority, a separate reviewer, the exact reviewed version and a rationale")
def _():
    a = S["ids"][0]
    as_user("ctrl"); expect_fail("select p2_itgc_impact_decide(%s,'approved','Reviewed and agreed with the reasoning',%s)", (a, S["h"]), "explicitly assigned")
    as_user("ext");  expect_fail("select p2_itgc_impact_decide(%s,'approved','Reviewed and agreed with the reasoning',%s)", (a, S["h"]), "explicitly assigned")
    as_super(); run("insert into engagement_permissions(organization_id,user_id,permission) values (%s,%s,'review.approve') on conflict do nothing", (orgA, users["ia"]))
    as_user("ia"); expect_fail("select p2_itgc_impact_decide(%s,'approved','Reviewed and agreed with the reasoning',%s)", (a, S["h"]), "separate reviewer")
    as_super(); run("delete from engagement_permissions where organization_id=%s and user_id=%s", (orgA, users["ia"]))
    as_user("adv")
    expect_fail("select p2_itgc_impact_decide(%s,'approved','Reviewed and agreed with the reasoning',%s)", (a, "0" * 64), "not the version you reviewed")
    expect_fail("select p2_itgc_impact_decide(%s,'approved','short',%s)", (a, S["h"]), "rationale")
    expect_fail("select p2_itgc_impact_decide(%s,'maybe','Reviewed and agreed with the reasoning',%s)", (a, S["h"]), "approved or returned")
    run("select p2_itgc_impact_decide(%s,'approved','Reviewed and agreed with the reasoning',%s)", (a, S["h"]))
    as_super(); assert q("select status, decided_by from itgc_impact_assessments where id=%s", (a,))[0] == ("approved", users["adv"])

@test("7. An approved assessment cannot be silently overwritten; reopening needs permission and a rationale and forces re-review")
def _():
    a = S["ids"][0]
    as_user("ia"); expect_fail("select p2_itgc_impact_assess(%s,'no_impact','Trying to change an approved conclusion quietly')", (a,), "already approved")
    expect_fail("select p2_itgc_impact_reopen(%s,'Because I want to change it now')", (a,), "not permitted")
    as_super(); expect_fail("update itgc_impact_assessments set assessment_text='silently changed' where id=%s", (a,), "cannot be overwritten")
    as_user("adv"); expect_fail("select p2_itgc_impact_reopen(%s,'short')", (a,), "rationale")
    run("select p2_itgc_impact_reopen(%s,'New configuration evidence arrived after approval')", (a,))
    as_super()
    assert q("select status, content_hash, decided_by from itgc_impact_assessments where id=%s", (a,))[0] == ("pending", None, None)
    as_user("ia"); h2 = q("select p2_itgc_impact_assess(%s,'cannot_rely','Fresh evidence shows the release control did not operate in the window.')", (a,))[0][0]
    assert h2 != S["h"]
    as_user("adv"); expect_fail("select p2_itgc_impact_decide(%s,'approved','Approving the older version by mistake',%s)", (a, S["h"]), "not the version you reviewed")
    run("select p2_itgc_impact_decide(%s,'returned','Needs the window dates stated before approval',%s)", (a, h2))
    as_user("ia"); h3 = q("select p2_itgc_impact_assess(%s,'cannot_rely','Window 1-14 Oct; release control did not operate; see evidence ref.')", (a,))[0][0]
    as_user("adv"); run("select p2_itgc_impact_decide(%s,'approved','Dates now stated; agreed',%s)", (a, h3))
    as_super(); assert q("select status, proposed_conclusion from itgc_impact_assessments where id=%s", (a,))[0] == ("approved", "cannot_rely")

@test("8. Externals read approved assessments only; another client sees nothing")
def _():
    b = S["ids"][1]
    for u in ("ext", "view"):
        as_user(u); assert [r[0] for r in q("select id from itgc_impact_assessments")] == [S["ids"][0]]
        assert SECRET not in json.dumps(q("select assessment_text, decision_note, label from itgc_impact_assessments"), default=str)
    as_user("ia_b"); assert q("select count(*) from itgc_impact_assessments")[0][0] == 0
    as_user("ia"); assert q("select count(*) from itgc_impact_assessments")[0][0] == 3

@test("9. Reports include impact assessments: counts reconcile and the backlog sees assessments awaiting review")
def _():
    as_user("ia"); q("select p2_itgc_impact_assess(%s,'no_impact','Dependent reconciliation control is unaffected by the failed release control.')", (S["ids"][1],))
    as_super(); run("insert into reporting_periods(id,organization_id,label,start_date,end_date) values (%s,%s,'2027-Q1','2027-01-01','2027-03-31') on conflict do nothing", (uid(), orgA))
    per = q("select id from reporting_periods where organization_id=%s order by start_date desc limit 1", (orgA,))[0][0]
    as_user("ia"); snap = q("select p2_report_compute(%s,%s,'itgc',null)", (orgA, per))[0][0]; bk = q("select p2_report_compute(%s,%s,'review_backlog',null)", (orgA, per))[0][0]
    snap = snap if isinstance(snap, dict) else json.loads(snap); bk = bk if isinstance(bk, dict) else json.loads(bk)
    m = {x["key"]: x for x in snap["sections"][0]["metrics"]}
    assert m["impact_total"]["count"] == 3 and m["impact_approved"]["count"] == 1 and m["impact_assessed"]["count"] == 1 and m["impact_pending"]["count"] == 1
    assert m["reliance_cannot_rely"]["count"] == 1 and m["reliance_no_impact"]["count"] == 0     # only APPROVED conclusions count as reliance
    assert m["impact_approved"]["count"] + m["impact_assessed"]["count"] + m["impact_pending"]["count"] + m["impact_returned"]["count"] == m["impact_total"]["count"]
    for x in snap["sections"][0]["metrics"]: assert x["count"] == len(x["records"]) or x["truncated"], x["key"]
    notes_txt = " ".join(snap["sections"][0]["notes"])
    assert "not yet tracked" not in notes_txt and "does not conclude that dependent controls failed" in notes_txt
    b = {x["key"]: x["count"] for x in bk["sections"][0]["metrics"]}
    assert b["backlog_itgc_impact"] == 1 and b["backlog_total"] >= 1

@test("10. Impact assessment events are audited, without the reasoning text")
def _():
    as_super()
    acts = {r[0] for r in q("select action from audit_log where entity_type='itgc_impact_assessments' and organization_id=%s", (orgA,))}
    assert {"created", "status_changed", "reopened"} <= acts, acts
    blob = json.dumps(q("select metadata from audit_log where entity_type='itgc_impact_assessments'"), default=str)
    assert "Fresh evidence" not in blob and SECRET not in blob

# ---------------- notifications ----------------
@test("11. Workflow events notify the right people and never the person who acted")
def _():
    ia, adv, ctrl = kinds("ia"), kinds("adv"), kinds("ctrl")
    assert "impact_review_requested" in adv and "impact_decided" in ia            # assessed -> reviewer; decided -> assessor
    assert "impact_assigned" in ctrl                                              # assignment -> assignee
    assert "impact_decided" not in adv                                            # reviewer who decided is not notified of own decision
    assert "impact_assigned" not in ia

@test("12. A user reads only their own notifications; other users and other clients see none of them")
def _():
    n_ia = len(notes("ia")); assert n_ia > 0
    as_user("ctrl"); assert all(r[0] != "impact_decided" for r in q("select kind from notifications"))
    as_user("ia_b"); assert q("select count(*) from notifications")[0][0] == 0
    as_user("ext"); assert q("select count(*) from notifications where kind like 'impact%'")[0][0] == 0
    as_super(); assert q("select count(*) from notifications")[0][0] > n_ia

@test("13. A notification is never created for someone outside the client (no cross-tenant delivery)")
def _():
    as_super(); before = q("select count(*) from notifications")[0][0]
    run("select p2_notify(%s,%s,'x','Outsider','should not exist','/dashboard/x',null,null)", (orgA, users["ia_b"]))
    run("select p2_notify(%s,%s,'x','Nobody','should not exist','/dashboard/x',null,null)", (orgA, None))
    assert q("select count(*) from notifications")[0][0] == before
    run("select p2_notify(%s,%s,'x','Bad link','link must be internal','https://evil.example/phish',null,null)", (orgA, users["ia"]))
    assert q("select link from notifications where title='Bad link'")[0][0] is None
    expect_fail("insert into notifications(organization_id,user_id,kind,title,link) values (%s,%s,'x','y','https://evil.example')", (orgA, users["ia"]), "notifications_link_internal")

@test("14. Ordinary users cannot create, edit or delete notifications; mark-read affects only their own")
def _():
    as_user("ia")
    expect_fail("insert into notifications(organization_id,user_id,kind,title) values (%s,%s,'x','forged')", (orgA, users["adv"]), "notification functions")
    for sql in ("update notifications set title='edited'", "update notifications set user_id=%s" % ("'" + users["adv"] + "'"), "delete from notifications"):
        try: cur.execute(sql); assert cur.rowcount == 0, "write not denied: " + sql
        except psycopg2.Error: pass
    unread = q("select count(*) from notifications where read_at is null")[0][0]; assert unread > 0
    assert q("select p2_notifications_mark_read(null)")[0][0] == unread
    assert q("select count(*) from notifications where read_at is null")[0][0] == 0
    as_super(); assert q("select count(*) from notifications where user_id=%s and read_at is null", (users["adv"],))[0][0] > 0   # adviser's untouched
    expect_fail("update notifications set title='tamper' where user_id=%s", (users["ia"],), "cannot be edited")
    as_user("adv"); ids = [r[0] for r in q("select id from notifications where read_at is null limit 1")]
    as_user("ia"); assert q("select p2_notifications_mark_read(%s::uuid[])", (ids,))[0][0] == 0       # cannot mark someone else's

@test("15. Revoked members lose access to their notifications")
def _():
    as_super(); assert q("select count(*) from notifications where user_id=%s", (users["view"],))[0][0] >= 0
    run("insert into notifications(organization_id,user_id,kind,title) values (%s,%s,'t','visible while a member')", (orgA, users["view"]))
    as_user("view"); assert q("select count(*) from notifications")[0][0] == 1
    as_super(); run("delete from organization_members where organization_id=%s and user_id=%s", (orgA, users["view"]))
    as_user("view"); assert q("select count(*) from notifications")[0][0] == 0

@test("16. Report events notify reviewers, the submitter/generator, and external readers on sharing")
def _():
    as_super(); run("insert into organization_members(organization_id,user_id,role) values (%s,%s,'viewer') on conflict do nothing", (orgA, users["view"]))
    per = q("select id from reporting_periods where organization_id=%s order by start_date desc limit 1", (orgA,))[0][0]
    as_user("ia"); p = q("select p2_report_generate(%s,%s,'ccm_aging',null)", (orgA, per))[0][0]; h = q("select p2_report_submit(%s)", (p,))[0][0]
    assert "report_review_requested" in kinds("adv")
    as_user("adv"); run("select p2_report_decide(%s,'approved','Counts agreed to source records',%s)", (p, h))
    assert "report_decided" in kinds("ia")
    assert "report_shared" not in kinds("ext")
    as_user("adv"); run("select p2_report_share(%s,true,'Auditor asked for the CCM aging report')", (p,))
    for u in ("ext", "view"):
        r = [x for x in notes(u) if x[0] == "report_shared"]; assert r and r[0][3] == "/dashboard/reports/" + str(p)

@test("17. Assignments and auditor requests notify; messages carry references only, never record contents")
def _():
    as_super()
    per = q("select id from reporting_periods where organization_id=%s order by start_date desc limit 1", (orgA,))[0][0]
    run("insert into ccm_exceptions(organization_id,reporting_period_id,control_id,exception_ref,status,severity,description,investigation_notes,assigned_to,source_type) values (%s,%s,%s,'ALR-9','open','low',%s,%s,%s,'manual')", (orgA, per, ctlA, SECRET, SECRET, users["ctrl"]))
    run("insert into follow_ups(organization_id,followup_ref,description,status,owner_user_id) values (%s,'FU-9',%s,'open',%s)", (orgA, SECRET, users["ia"]))
    run("insert into test_plans(organization_id,control_id,name,assigned_to) values (%s,%s,'TP assign',%s)", (orgA, ctlA, users["ctrl"]))
    run("insert into auditor_requests(organization_id,title,description,status,requested_by) values (%s,'Provide JE listing',%s,'open',%s)", (orgA, SECRET, users["ext"]))
    ctrl_k, ia_k = kinds("ctrl"), kinds("ia")
    assert "alert_assigned" in ctrl_k and "test_assigned" in ctrl_k and "followup_assigned" in ia_k
    assert "auditor_request_received" in kinds("cfo") and "auditor_request_received" in kinds("owner")
    run("update auditor_requests set status='responded' where title='Provide JE listing'")
    assert "auditor_request_responded" in kinds("ext")
    blob = json.dumps(q("select title, body, link from notifications"), default=str)
    assert SECRET not in blob, "notification leaked record contents"

@test("18. A failure inside notification delivery never blocks the underlying workflow")
def _():
    as_super()
    run("alter table notifications disable trigger notifications_guard")
    run("alter table notifications add constraint notifications_force_fail check (kind <> 'followup_assigned') not valid")
    try:
        run("insert into follow_ups(organization_id,followup_ref,description,status,owner_user_id) values (%s,'FU-FAIL','x','open',%s)", (orgA, users["ctrl"]))
        assert q("select count(*) from follow_ups where followup_ref='FU-FAIL'")[0][0] == 1
    finally:
        run("alter table notifications drop constraint notifications_force_fail")
        run("alter table notifications enable trigger notifications_guard")

finish()
