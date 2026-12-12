"""Phase 3 / Module 1 DB acceptance tests: news, ribbon, contact requests, platform activity log.
Run: python3 tests/db/run_public_site_tests.py"""
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from common import *

run("insert into platform_admins(user_id) values (%s)", (users["owner"],))
S = {}
def denied(sql, params=None):
    try: cur.execute(sql, params)
    except psycopg2.Error: return
    assert cur.rowcount == 0, f"write not denied: {sql[:80]}"
def save(slug, title="Release notes", summary="A summary of at least ten chars", body="Body text that is long enough to publish.", cat="release",
         link=None, ribbon=False, order=100, expires=None, pub=None, pid=None):
    return q("select p3_news_save(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)", (pid, slug, title, summary, body, cat, "Benve team", link, None, ribbon, order, expires, pub))[0][0]
def anon_news(): as_anon(); r = q("select slug from p3_public_news(50)"); as_admin(); return [x[0] for x in r]
def anon_ribbon(): as_anon(); r = q("select slug from p3_public_ribbon()"); as_admin(); return [x[0] for x in r]

@test("1. Anonymous visitors have no direct table access to news, contact requests or platform events")
def _():
    as_anon()
    for t in ("news_items", "contact_requests", "platform_events", "platform_admins"):
        expect_fail(f"select count(*) from {t}", None, "permission denied")

@test("2. Only a platform administrator can manage news or read the inbox; other signed-in users cannot")
def _():
    as_user("ia")
    expect_fail("select p3_news_save(null,'x-news','Title','A summary of ten+','Body body body body body body','release',null,null,null,false,100,null,null)", None, "not permitted")
    expect_fail("select p3_news_set_status(%s,'published')", (uid(),), "not permitted")
    expect_fail("select p3_contact_set_status(%s,'closed',null)", (uid(),), "not permitted")
    for t in ("news_items", "contact_requests", "platform_events"): assert q(f"select count(*) from {t}")[0][0] == 0
    as_user("ext"); expect_fail("select p3_news_set_status(%s,'published')", (uid(),), "not permitted")

@test("3. A draft is invisible to the public; publishing needs a summary and body; publishing makes it public")
def _():
    as_admin(); S["a"] = save("first-update", ribbon=True, order=2)
    assert anon_news() == [] and anon_ribbon() == []                                   # draft: not public anywhere
    as_anon(); assert q("select count(*) from p3_public_news_item('first-update')")[0][0] == 0
    as_admin(); S["thin"] = save("thin-one", summary="short", body="tiny")
    expect_fail("select p3_news_set_status(%s,'published')", (S["thin"],), "summary and a body")
    run("select p3_news_set_status(%s,'published')", (S["a"],))
    assert anon_news() == ["first-update"] and anon_ribbon() == ["first-update"]
    as_anon(); r = q("select slug, title, body, author_name from p3_public_news_item('first-update')"); assert len(r) == 1 and r[0][2].startswith("Body text")

@test("4. Public functions expose only published fields (no ids, drafts, creators or internal columns)")
def _():
    as_anon(); cur.execute("select * from p3_public_news_item('first-update')"); cols = [d[0] for d in cur.description]; as_super()
    assert set(cols) == {"slug", "title", "summary", "body", "category", "author_name", "published_at", "link_url", "link_label"}, cols
    as_anon(); cur.execute("select * from p3_public_ribbon()"); assert [d[0] for d in cur.description] == ["slug", "title", "category"]; as_super()

@test("5. Unpublish and archive remove an item from public view; archived items cannot jump straight back to published")
def _():
    as_admin(); run("select p3_news_set_status(%s,'unpublished')", (S["a"],))
    assert anon_news() == [] and anon_ribbon() == []
    run("select p3_news_set_status(%s,'archived')", (S["a"],))
    expect_fail("select p3_news_set_status(%s,'published')", (S["a"],), "illegal news transition")
    run("select p3_news_set_status(%s,'draft')", (S["a"],)); run("select p3_news_set_status(%s,'published')", (S["a"],))
    assert anon_news() == ["first-update"]

@test("6. A future publication date stays hidden; ribbon needs the flag, respects expiry, and is ordered")
def _():
    as_admin()
    fut = save("scheduled-item", ribbon=True, pub="2999-01-01T00:00:00Z"); run("select p3_news_set_status(%s,'published')", (fut,))
    assert "scheduled-item" not in anon_news() and "scheduled-item" not in anon_ribbon()
    r1 = save("ribbon-b", ribbon=True, order=1); run("select p3_news_set_status(%s,'published')", (r1,))
    exp = save("ribbon-expired", ribbon=True, order=0, expires="2000-01-01T00:00:00Z"); run("select p3_news_set_status(%s,'published')", (exp,))
    noribbon = save("not-in-ribbon", ribbon=False, order=0); run("select p3_news_set_status(%s,'published')", (noribbon,))
    assert anon_ribbon() == ["ribbon-b", "first-update"], anon_ribbon()               # ordered by ribbon_order, expired + non-ribbon excluded
    assert "not-in-ribbon" in anon_news() and "ribbon-expired" in anon_news()

@test("7. Input constraints: unsafe link schemes, bad slugs and over-long text are rejected")
def _():
    as_admin()
    expect_fail("select p3_news_save(null,'bad-link','Title ok','A summary of ten+','Body body body body body body','release',null,%s,null,false,100,null,null)", ("javascript:alert(1)",), "news_link")
    expect_fail("select p3_news_save(null,'Bad Slug!','Title ok','A summary of ten+','Body body body body body body','release',null,null,null,false,100,null,null)", None, "news_slug")
    expect_fail("select p3_news_save(null,'bad-cat','Title ok','A summary of ten+','Body body body body body body','weather',null,null,null,false,100,null,null)", None, "news_category")
    save("good-link", link="https://example.com/release")

@test("8. Even an administrator cannot write news directly or delete it; items are archived, not deleted")
def _():
    as_admin()
    denied("update news_items set status='published'"); denied("delete from news_items")
    as_super(); expect_fail("delete from news_items", None, "archived, not deleted")

@test("9. Contact form: a valid request is recorded with a reference; delivery is reported honestly as not configured")
def _():
    as_anon(); r = q("select p3_submit_contact('demo','Ada Lovelace','ada@example.com','Analytical Co','I would like a walkthrough of the platform.',%s,'',9000)", ("iphash-1",))[0][0]; as_super()
    r = r if isinstance(r, dict) else json.loads(r)
    assert r["recorded"] is True and len(r["reference"]) == 8
    row = q("select status, notify_status, kind from contact_requests where email='ada@example.com'")[0]
    assert row == ("received", "not_configured", "demo")                              # stored; nothing claims an email was sent

@test("10. Contact validation rejects bad input with plain codes")
def _():
    as_anon()
    for args, code in [(("contact", "A", "a@b.co", "", "A long enough message here"), "invalid_name"), (("contact", "Alan", "not-an-email", "", "A long enough message here"), "invalid_email"),
                       (("contact", "Alan", "a@b.co", "", "short"), "invalid_message"), (("contact", "Alan", "a@b.co", "x" * 200, "A long enough message here"), "invalid_company"),
                       (("sell_me", "Alan", "a@b.co", "", "A long enough message here"), "invalid_request")]:
        expect_fail("select p3_submit_contact(%s,%s,%s,%s,%s,'ipx','',9000)", args, code)

@test("11. Spam controls: honeypot and instant submissions are stored as spam, never as genuine requests, and do not use up the limits")
def _():
    as_anon()
    a = q("select p3_submit_contact('contact','Bot One','bot1@example.com','','Buy cheap stuff now please',%s,'http://spam.example',9000)", ("iphash-2",))[0][0]
    b = q("select p3_submit_contact('contact','Bot Two','bot2@example.com','','Buy cheap stuff now please',%s,'',300)", ("iphash-2",))[0][0]; as_super()
    for r in (a, b): assert (r if isinstance(r, dict) else json.loads(r))["recorded"] is False
    assert q("select count(*) from contact_requests where status='spam'")[0][0] == 2
    assert q("select count(*) from contact_requests where status='received' and email like 'bot%'")[0][0] == 0

@test("12. Rate limits: per network address (5 per hour) and per email (3 per day)")
def _():
    as_anon()
    for i in range(5): q("select p3_submit_contact('contact','Limit Tester','lt%s@example.com','','This is a genuine looking message',%s,'',9000)", (i, "iphash-limit"))
    expect_fail("select p3_submit_contact('contact','Limit Tester','lt9@example.com','','This is a genuine looking message',%s,'',9000)", ("iphash-limit",), "rate_limited")
    for i in range(3): q("select p3_submit_contact('contact','Mail Tester','same@example.com','','This is a genuine looking message',%s,'',9000)", (f"iphash-m{i}",))
    expect_fail("select p3_submit_contact('contact','Mail Tester','SAME@example.com','','This is a genuine looking message',%s,'',9000)", ("iphash-m9",), "rate_limited")

@test("13. The inbox is for administrators; handling a request is logged; submitted content cannot be edited")
def _():
    as_user("cfo"); assert q("select count(*) from contact_requests")[0][0] == 0
    as_admin(); rid = q("select id from contact_requests where email='ada@example.com'")[0][0]
    assert q("select count(*) from contact_requests")[0][0] >= 1
    run("select p3_contact_set_status(%s,'answered','Replied by email')", (rid,))
    expect_fail("select p3_contact_set_status(%s,'bogus',null)", (rid,), "unknown status")
    as_super(); assert q("select status, handled_by from contact_requests where id=%s", (rid,))[0] == ("answered", users["owner"])
    expect_fail("update contact_requests set message='edited' where id=%s", (rid,), "cannot be edited")
    expect_fail("delete from contact_requests where id=%s", (rid,), "retained")

@test("14. Platform activity history records news and contact events, is append-only, admin-only, and holds no content")
def _():
    as_admin(); acts = {r[0] for r in q("select action from platform_events")}
    assert {"news_created", "news_published", "news_unpublished", "news_archived", "news_edited", "contact_answered"} <= acts or {"news_created", "news_published", "contact_answered"} <= acts, acts
    blob = json.dumps(q("select detail from platform_events"), default=str)
    assert "Body text" not in blob and "walkthrough" not in blob and "ada@example.com" not in blob
    for sql in ("update platform_events set action='x'", "delete from platform_events"): denied(sql)
    as_super(); expect_fail("update platform_events set action='x'", None, "append-only")
    as_user("ia"); assert q("select count(*) from platform_events")[0][0] == 0

@test("15. Anonymous users can run exactly the four public functions and no administration function")
def _():
    as_super()
    ok = {r[0] for r in q("select proname from pg_proc p where pronamespace='public'::regnamespace and proname like 'p3\\_%' and has_function_privilege('anon', p.oid, 'execute')")}
    assert ok == {"p3_public_news", "p3_public_news_item", "p3_public_ribbon", "p3_submit_contact"}, ok

finish()
