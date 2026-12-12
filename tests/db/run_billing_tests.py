"""Phase 3 / Module 4 foundation: webhook event handling, stale-event protection, entitlements, explicit activation.
Run: python3 tests/db/run_billing_tests.py   (the service role is simulated by the superuser; ordinary users use normal credentials)"""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from common import *

run("insert into platform_admins(user_id) values (%s)", (users["owner"],))
T0 = "2026-10-01T10:00:00Z"
def apply(ts, status, org=None, plan="growth", cust="cus_A", sub="sub_A", pend="2026-11-01", trial=None, cancel=False):
    return q("select p3_billing_apply_subscription(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)", (ts, org or orgA, cust, sub, status, plan, "price_growth", pend, trial, cancel))[0][0]
def ent(user, org=None):
    as_user(user); r = q("select p3_entitlement(%s)", (org or orgA,))[0][0]; as_super(); return r if isinstance(r, dict) else json.loads(r)
def fu(org, ref): return ("insert into follow_ups(organization_id,followup_ref,description,status) values (%s,%s,'x','open')", (org, ref))
def row(org=None): return q("select billing_status, plan, billing_activated, last_event_created, past_due_since is not null, cancel_at_period_end from organization_billing where organization_id=%s", (org or orgA,))[0]

@test("1. Creating a workspace never creates billing state, charges, or restrictions")
def _():
    o = uid(); run("insert into organizations(id,name) values (%s,'Fresh workspace')", (o,))
    assert q("select count(*) from organization_billing where organization_id=%s", (o,))[0][0] == 0
    assert q("select count(*) from organization_billing")[0][0] == 0
    e = ent("owner"); assert e["access"] == "full" and e["state"] == "not_billed"

@test("2. Webhook events are claimed once: duplicates are recognised, in-flight deliveries wait, failed ones can be retried")
def _():
    c = lambda: q("select p3_billing_claim_event('evt_1','customer.subscription.updated',%s,'sub_A')", (T0,))[0][0]
    assert c() == "new"
    assert c() == "in_progress"                                         # a second delivery while the first is running
    run("select p3_billing_finish_event('evt_1','failed',%s,'db unavailable')", (orgA,))
    assert c() == "retry" and q("select attempts from billing_webhook_events where stripe_event_id='evt_1'")[0][0] == 2
    run("select p3_billing_finish_event('evt_1','processed',%s,null)", (orgA,))
    assert c() == "duplicate" and c() == "duplicate"                    # safe to deliver again and again
    assert q("select count(*) from billing_webhook_events where stripe_event_id='evt_1'")[0][0] == 1
    q("select p3_billing_claim_event('evt_2','x',%s,null)", (T0,)); run("update billing_webhook_events set last_attempt_at = now() - interval '10 minutes' where stripe_event_id='evt_2'")
    assert q("select p3_billing_claim_event('evt_2','x',%s,null)", (T0,))[0][0] == "retry"   # a stalled attempt is picked up again
    q("select p3_billing_claim_event('evt_3','invoice.paid',%s,null)", (T0,)); run("select p3_billing_finish_event('evt_3','ignored',null,'no organization')")
    assert q("select p3_billing_claim_event('evt_3','invoice.paid',%s,null)", (T0,))[0][0] == "duplicate"

@test("3. Subscription state applies, activates billing, and an older event can never overwrite a newer one")
def _():
    assert apply("2026-10-01T10:00:00Z", "active") == "applied"
    assert row()[:3] == ("active", "growth", True)
    assert apply("2026-10-01T09:00:00Z", "canceled") == "stale"          # arrives late: must be ignored
    assert row()[0] == "active"
    assert apply("2026-10-02T10:00:00Z", "past_due") == "applied" and row()[0] == "past_due" and row()[4] is True
    assert apply("2026-10-01T12:00:00Z", "active") == "stale" and row()[0] == "past_due"
    assert apply("2026-10-02T10:00:00Z", "past_due") == "applied"        # an identical redelivery is harmless
    assert apply("2026-10-03T10:00:00Z", "active", cancel=True) == "applied"
    r = row(); assert r[0] == "active" and r[4] is False and r[5] is True   # recovery clears past-due; scheduled cancellation is recorded

@test("4. Unknown workspaces and unknown statuses are rejected; nothing is invented")
def _():
    assert apply("2026-10-04T10:00:00Z", "active", org=uid()) == "unknown_org"
    expect_fail("select p3_billing_apply_subscription(%s,%s,'c','s','paid_up','growth','p',null,null,false)", ("2026-10-05T10:00:00Z", orgA), "unknown billing status")

@test("5. Only the system (service role) can record events or apply state: signed-in and anonymous users cannot")
def _():
    for who in ("ia", "owner", "cfo"):
        as_user(who)
        expect_fail("select p3_billing_apply_subscription(%s,%s,'c','s','active','growth','p',null,null,false)", ("2026-12-01T00:00:00Z", orgA), "permission denied")
        expect_fail("select p3_billing_claim_event('evt_x','x',%s,null)", (T0,), "permission denied")
        expect_fail("select p3_billing_finish_event('evt_1','failed',null,null)", None, "permission denied")
        expect_fail("select p3_billing_org_for_customer('cus_A','sub_A')", None, "permission denied")
    as_anon(); expect_fail("select p3_entitlement(%s)", (orgA,), "permission denied")
    as_super()
    assert row()[0] == "active"

@test("6. Entitlements follow the documented policy: open when active/trialing/awaiting, grace when past due, read-only after")
def _():
    run("update organization_billing set billing_status='trialing', past_due_since=null where organization_id=%s", (orgA,))
    assert ent("ia")["access"] == "full" and ent("ia")["state"] == "trialing"
    run("update organization_billing set billing_status='none' where organization_id=%s", (orgA,))
    e = ent("ia"); assert e["access"] == "full" and "no subscription has started" in e["reason"]
    run("update organization_billing set billing_status='past_due', past_due_since=now() - interval '2 days' where organization_id=%s", (orgA,))
    e = ent("ia"); assert e["access"] == "full" and e["state"] == "past_due" and e["grace_ends_at"]
    run("update organization_billing set past_due_since=now() - interval '8 days' where organization_id=%s", (orgA,))
    e = ent("ia"); assert e["access"] == "read_only" and "grace period" in e["reason"]
    run("update organization_billing set billing_status='canceled' where organization_id=%s", (orgA,))
    e = ent("ia"); assert e["access"] == "read_only" and "readable and downloadable" in e["reason"]

@test("7. Read-only is a write restriction only: retained records stay readable for every member")
def _():
    for u in ("ia", "ext", "owner"):
        as_user(u); assert q("select count(*) from evidence where organization_id=%s", (orgA,))[0][0] >= 1 or u == "ext"
    as_user("ia"); assert q("select count(*) from controls")[0][0] >= 1
    as_super(); run("update organization_billing set billing_status='active', past_due_since=null where organization_id=%s", (orgA,))
    assert ent("ia")["access"] == "full"

@test("8. Entitlement can be read only by members of that workspace (and platform administrators)")
def _():
    as_user("ia_b"); expect_fail("select p3_entitlement(%s)", (orgA,), "not permitted")
    as_user("ia"); expect_fail("select p3_entitlement(%s)", (orgB,), "not permitted")
    as_super(); run("insert into platform_admins(user_id) values (%s) on conflict do nothing", (users["ia_b"],))
    assert ent("ia_b", orgA)["access"] == "full"; run("delete from platform_admins where user_id=%s", (users["ia_b"],))

@test("9. Activation is an explicit operator action, charges nothing, creates no subscription, and is logged")
def _():
    as_user("cfo"); expect_fail("select p3_billing_activate(%s,'growth')", (orgB,), "not permitted")
    as_user("ia_b"); expect_fail("select p3_billing_activate(%s,'growth')", (orgB,), "not permitted")
    as_admin(); expect_fail("select p3_billing_activate(%s,'gold')", (orgB,), "unknown plan")
    run("select p3_billing_activate(%s,'starter')", (orgB,))
    as_super()
    r = q("select billing_activated, billing_status, stripe_customer_id, stripe_subscription_id, plan from organization_billing where organization_id=%s", (orgB,))[0]
    assert r == (True, "none", None, None, "starter")                           # activated, but no customer and no subscription
    assert ent("ia_b", orgB)["access"] == "full"                                # and not locked out by being activated
    as_admin(); assert "billing_activated" in {x[0] for x in q("select action from platform_events")}

@test("10. Billing event log is admin-readable, append-only, and holds no card or customer details")
def _():
    as_user("ia"); assert q("select count(*) from billing_webhook_events")[0][0] == 0
    as_admin(); assert q("select count(*) from billing_webhook_events")[0][0] >= 3
    cols = {r[0] for r in q("select column_name from information_schema.columns where table_name='billing_webhook_events'")}
    assert not ({"payload", "email", "card", "customer_email"} & cols), cols
    for sql in ("update billing_webhook_events set status='processed'", "delete from billing_webhook_events"):
        try: cur.execute(sql); assert cur.rowcount == 0
        except psycopg2.Error: pass
    as_super(); expect_fail("delete from billing_webhook_events", None, "retained")

@test("11. Customer lookup finds the workspace by subscription or customer, never across workspaces")
def _():
    as_super()
    assert q("select p3_billing_org_for_customer('cus_A','sub_A')")[0][0] == orgA
    assert q("select p3_billing_org_for_customer('cus_nope','sub_nope')")[0][0] is None
    assert q("select p3_billing_org_for_customer(null,null)")[0][0] is None

@test("12. A read-only workspace blocks ordinary writes in the database, for every role, but never reads")
def _():
    as_super(); run("update organization_billing set billing_status='canceled', past_due_since=null where organization_id=%s", (orgA,))
    run("insert into follow_ups(id,organization_id,followup_ref,description,status) values (%s,%s,'FU-EXIST','x','open')", (uid(), orgA))
    for u in ("ia", "owner", "cfo"):
        as_user(u)
        expect_fail(*fu(orgA, "RO-" + u), "read-only")
        expect_fail("update follow_ups set description='changed' where organization_id=%s", (orgA,), "read-only")
    as_user("ia")
    expect_fail("insert into evidence(organization_id,file_name,storage_path) values (%s,'n.pdf','a/n.pdf')", (orgA,), "read-only")
    assert q("select count(*) from follow_ups where organization_id=%s", (orgA,))[0][0] >= 1 and q("select count(*) from evidence where organization_id=%s", (orgA,))[0][0] >= 1

@test("13. Other workspaces are unaffected, and so are workspaces whose billing was never activated")
def _():
    as_user("ia_b"); run(*fu(orgB, "B-OK"))
    as_super(); run("delete from organization_billing where organization_id=%s", (orgB,))
    as_user("ia_b"); run(*fu(orgB, "B-OK2"))

@test("14. Access can still be revoked while read-only (membership, billing and audit paths are not blocked)")
def _():
    as_user("owner"); run("select p2_remove_member(%s,%s)", (orgA, users["view"]))
    as_super(); assert q("select count(*) from organization_members where organization_id=%s and user_id=%s", (orgA, users["view"]))[0][0] == 0
    run("insert into organization_members(organization_id,user_id,role) values (%s,%s,'viewer')", (orgA, users["view"]))
    as_user("ia"); assert q("select p3_org_read_only(%s)", (orgA,))[0][0] is True
    as_user("ia_b"); assert q("select p3_org_read_only(%s)", (orgA,))[0][0] is False        # cannot probe another client's billing state
    as_anon(); expect_fail("select p3_org_read_only(%s)", (orgA,), "permission denied")

@test("15. Paying again restores write access immediately")
def _():
    as_super(); assert apply("2026-11-01T10:00:00Z", "active") == "applied"
    as_user("ia"); run(*fu(orgA, "RO-2"))
    assert ent("ia")["access"] == "full"

@test("16. Past-due inside the grace period still allows writes; beyond it, writes stop")
def _():
    as_super(); run("update organization_billing set billing_status='past_due', past_due_since=now() - interval '3 days' where organization_id=%s", (orgA,))
    as_user("ia"); run(*fu(orgA, "GR-1"))
    as_super(); run("update organization_billing set past_due_since=now() - interval '9 days' where organization_id=%s", (orgA,))
    as_user("ia"); expect_fail(*fu(orgA, "GR-2"), "read-only")

finish()
