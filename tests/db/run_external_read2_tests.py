"""Priority 2 DB tests: external auditors/viewers see only APPROVED ICFR reports and certifications.
Run: python3 tests/db/run_external_read2_tests.py (synthetic data only)"""
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from common import *

S = {}
INTERNAL = ("owner", "cfo", "ctrl", "ia", "adv")
EXTERNAL = ("ext", "view")

def counts(u):
    as_user(u)
    return {t: q(f"select count(*) from {t} where organization_id=%s", (orgA,))[0][0]
            for t in ("icfr_reports", "certifications", "sub_certifications", "icfr_changes")}

@test("0. Setup: draft + approved ICFR report and certification, each with sub-certification and change disclosure")
def _():
    as_super()
    run("insert into icfr_reports(organization_id,status,draft_text) values (%s,'draft','DRAFT report text')", (orgA,))
    run("insert into icfr_reports(organization_id,status,draft_text) values (%s,'approved','Final report text')", (orgA,))
    S["c_draft"] = q("insert into certifications(organization_id,period,status) values (%s,'Q3','under_review') returning id", (orgA,))[0][0]
    S["c_ok"] = q("insert into certifications(organization_id,period,status) values (%s,'Q2','approved') returning id", (orgA,))[0][0]
    for c in (S["c_draft"], S["c_ok"]):
        run("insert into sub_certifications(organization_id,certification_id,name,status) values (%s,%s,'Plant manager','signed')", (orgA, c))
        run("insert into icfr_changes(organization_id,certification_id,description) values (%s,%s,'New ERP module')", (orgA, c))
    run("insert into icfr_changes(organization_id,certification_id,description) values (%s,null,'Orphan change')", (orgA,))

@test("1. Internal roles see everything (unchanged)")
def _():
    for u in INTERNAL:
        c = counts(u)
        assert c == {"icfr_reports": 2, "certifications": 2, "sub_certifications": 2, "icfr_changes": 3}, (u, c)

@test("2. External auditor and viewer see only approved reports/certifications and what hangs off an approved certification")
def _():
    for u in EXTERNAL:
        c = counts(u)
        assert c == {"icfr_reports": 1, "certifications": 1, "sub_certifications": 1, "icfr_changes": 1}, (u, c)
        as_user(u)
        assert [r[0] for r in q("select draft_text from icfr_reports where organization_id=%s", (orgA,))] == ["Final report text"]

@test("3. Visibility follows the status: an under-review certification appears when approved and hides when sent back")
def _():
    as_super(); run("update certifications set status='approved' where id=%s", (S["c_draft"],))
    c = counts("ext"); assert c["certifications"] == 2 and c["sub_certifications"] == 2 and c["icfr_changes"] == 2, c
    as_super(); run("update certifications set status='under_review' where id=%s", (S["c_draft"],))
    c = counts("view"); assert c["certifications"] == 1 and c["icfr_changes"] == 1, c
    as_super(); run("update icfr_reports set status='under_review' where status='approved'")
    assert counts("ext")["icfr_reports"] == 0

@test("4. Other tenants see nothing")
def _():
    as_user("ia_b")
    for t in ("icfr_reports", "certifications", "sub_certifications", "icfr_changes"):
        assert q(f"select count(*) from {t} where organization_id=%s", (orgA,))[0][0] == 0, t

@test("5. The shared auditor-hub tables are not touched by this migration")
def _():
    as_super()
    pols = {r[0] for r in q("select tablename from pg_policies where policyname='p2 external sees approved only'")}
    assert pols == {"icfr_reports", "certifications", "sub_certifications", "icfr_changes"}, pols

finish()
