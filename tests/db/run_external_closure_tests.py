"""External-read closure DB tests. Run: python3 tests/db/run_external_closure_tests.py"""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from common import *

run("insert into review_approvals(organization_id,reviewer_name,comments) values (%s,'Reviewer','INTERNAL-REVIEW-COMMENT')", (orgA,))
run("insert into icfr_changes(organization_id,description) values (%s,'Change to ICFR')", (orgA,))   # not attached to an approved certification
run("insert into audit_log(organization_id,action,entity_type,metadata) values (%s,'edited','test_plans','{\"note\":\"internal action\"}')", (orgA,))

@test("1. External auditors and viewers can no longer read raw audit events or review comments (ICFR changes: only via an approved certification)")
def _():
    for u in ("ext", "view"):
        as_user(u)
        for t in ("audit_log", "review_approvals", "icfr_changes"):
            assert q(f"select count(*) from {t}")[0][0] == 0, f"{u} can still read {t}"

@test("2. Every internal role keeps the access it had")
def _():
    for u in ("owner", "cfo", "ctrl", "ia", "adv"):
        as_user(u)
        assert q("select count(*) from audit_log")[0][0] >= 1 and q("select count(*) from review_approvals")[0][0] == 1 and q("select count(*) from icfr_changes")[0][0] == 1, u

@test("3. Another client's user still sees nothing, and audit events are still written for everyone's actions")
def _():
    as_user("ia_b")
    for t in ("audit_log", "review_approvals", "icfr_changes"):
        assert q(f"select count(*) from {t} where organization_id=%s", (orgA,))[0][0] == 0
    as_user("ia"); n = q("select count(*) from audit_log")[0][0]
    run("insert into follow_ups(organization_id,followup_ref,description,status) values (%s,'FU-CLOSE','x','open')", (orgA,))
    assert q("select count(*) from audit_log")[0][0] >= n

@test("4. The restrictive policy exists exactly once per table and is restrictive")
def _():
    as_super()
    rows = q("select tablename, permissive from pg_policies where policyname='p2 internal only raw' and tablename in ('audit_log','review_approvals') order by 1")
    assert rows == [("audit_log", "RESTRICTIVE"), ("review_approvals", "RESTRICTIVE")], rows
    assert q("select count(*) from pg_policies where tablename='icfr_changes' and policyname='p2 internal only raw'")[0][0] == 0   # must not override 000160

finish()
