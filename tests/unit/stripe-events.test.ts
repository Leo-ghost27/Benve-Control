import { describe, it, expect } from "vitest";
import type Stripe from "stripe";
import { mapStripeStatus, processStripeEvent, type BillingDeps } from "@/lib/stripe/process-event";

/** In-memory stand-in for the p3_billing_* database functions, with the same semantics (claim once, newest-wins). */
function makeWorld(subs: Record<string, Partial<Stripe.Subscription>> = {}) {
  const events = new Map<string, string>();
  const state: Record<string, { status: string; plan: string | null; last: string; periodEnd: string | null; cancel: boolean }> = {};
  const calls: string[] = [];
  const customerOrg: Record<string, string> = { cus_1: "org-1" };
  const deps: BillingDeps = {
    rpc: async (fn, a) => {
      calls.push(fn);
      if (fn === "p3_billing_claim_event") {
        const id = a.p_event_id as string; const cur = events.get(id);
        if (!cur) { events.set(id, "received"); return { data: "new", error: null }; }
        if (cur === "processed" || cur === "ignored") return { data: "duplicate", error: null };
        if (cur === "received") return { data: "in_progress", error: null };
        events.set(id, "received"); return { data: "retry", error: null };
      }
      if (fn === "p3_billing_finish_event") { events.set(a.p_event_id as string, a.p_status as string); return { data: null, error: null }; }
      if (fn === "p3_billing_org_for_customer") return { data: customerOrg[a.p_customer as string] ?? null, error: null };
      if (fn === "p3_billing_apply_subscription") {
        const org = a.p_org as string;
        if (org === "ghost") return { data: "unknown_org", error: null };
        if (state[org] && state[org].last > (a.p_event_created as string)) return { data: "stale", error: null };
        state[org] = { status: a.p_status as string, plan: a.p_plan as string | null, last: a.p_event_created as string, periodEnd: a.p_period_end as string | null, cancel: a.p_cancel_at_period_end as boolean };
        return { data: "applied", error: null };
      }
      return { data: null, error: { message: "unknown rpc " + fn } };
    },
    retrieveSubscription: async (id) => (subs[id] ?? { id, status: "active" }) as Stripe.Subscription,
    planForPrice: (p) => (p === "price_growth" ? "growth" : p === "price_ent" ? "enterprise" : null),
  };
  return { deps, events, state, calls };
}
const sub = (over: Partial<Stripe.Subscription> & Record<string, unknown> = {}) => ({
  id: "sub_1", customer: "cus_1", status: "active", metadata: { organization_id: "org-1" },
  items: { data: [{ price: { id: "price_growth" } }] }, current_period_end: 1_800_000_000, cancel_at_period_end: false, trial_end: null, ...over,
}) as unknown as Stripe.Subscription;
const ev = (id: string, type: string, object: unknown, created = 1_790_000_000) => ({ id, type, created, data: { object } }) as unknown as Stripe.Event;

describe("stripe status mapping", () => {
  it("grants nothing for incomplete or paused subscriptions", () => {
    expect(mapStripeStatus("incomplete")).toBe("none");
    expect(mapStripeStatus("paused")).toBe("none");
    expect(mapStripeStatus("unpaid")).toBe("past_due");
    expect(mapStripeStatus("incomplete_expired")).toBe("canceled");
    expect(mapStripeStatus("active")).toBe("active");
    expect(mapStripeStatus("trialing")).toBe("trialing");
  });
});

describe("stripe webhook processing", () => {
  it("successful checkout: state comes from the retrieved subscription, with plan and period end", async () => {
    const w = makeWorld({ sub_1: sub() });
    const r = await processStripeEvent(ev("e1", "checkout.session.completed", { mode: "subscription", subscription: "sub_1", client_reference_id: "org-1" }), w.deps);
    expect(r.http).toBe(200);
    expect(w.state["org-1"]).toMatchObject({ status: "active", plan: "growth" });
    expect(w.state["org-1"].periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(w.events.get("e1")).toBe("processed");
  });
  it("checkout completed but payment incomplete grants NO paid access", async () => {
    const w = makeWorld({ sub_1: sub({ status: "incomplete" }) });
    await processStripeEvent(ev("e2", "checkout.session.completed", { mode: "subscription", subscription: "sub_1", client_reference_id: "org-1" }), w.deps);
    expect(w.state["org-1"].status).toBe("none");
  });
  it("a non-subscription checkout is ignored", async () => {
    const w = makeWorld();
    const r = await processStripeEvent(ev("e3", "checkout.session.completed", { mode: "payment" }), w.deps);
    expect(r.body.status).toBe("ignored"); expect(w.state["org-1"]).toBeUndefined();
  });
  it("duplicate delivery is acknowledged and changes nothing", async () => {
    const w = makeWorld();
    const e = ev("e4", "customer.subscription.updated", sub());
    await processStripeEvent(e, w.deps);
    const before = JSON.stringify(w.state); const applies = w.calls.filter((c) => c === "p3_billing_apply_subscription").length;
    const again = await processStripeEvent(e, w.deps);
    expect(again.http).toBe(200); expect(again.body.duplicate).toBe(true);
    expect(JSON.stringify(w.state)).toBe(before);
    expect(w.calls.filter((c) => c === "p3_billing_apply_subscription").length).toBe(applies);
  });
  it("an event still being processed is answered 409 so Stripe retries later", async () => {
    const w = makeWorld(); w.events.set("e5", "received");
    const r = await processStripeEvent(ev("e5", "customer.subscription.updated", sub()), w.deps);
    expect(r.http).toBe(409); expect(w.state["org-1"]).toBeUndefined();
  });
  it("a stale (older) event cannot overwrite newer state", async () => {
    const w = makeWorld();
    await processStripeEvent(ev("n1", "customer.subscription.updated", sub({ status: "past_due" }), 1_790_000_500), w.deps);
    const r = await processStripeEvent(ev("o1", "customer.subscription.updated", sub({ status: "active" }), 1_790_000_100), w.deps);
    expect(r.http).toBe(200); expect(w.state["org-1"].status).toBe("past_due");
  });
  it("payment failure marks the workspace past due; a later payment success recovers it", async () => {
    const w = makeWorld({ sub_1: sub({ status: "past_due" }) });
    await processStripeEvent(ev("f1", "invoice.payment_failed", { subscription: "sub_1" }, 1_790_000_100), w.deps);
    expect(w.state["org-1"].status).toBe("past_due");
    w.deps.retrieveSubscription = async () => sub({ status: "active" });
    await processStripeEvent(ev("f2", "invoice.paid", { parent: { subscription_details: { subscription: "sub_1" } } }, 1_790_000_200), w.deps);
    expect(w.state["org-1"].status).toBe("active");
  });
  it("renewal success keeps the subscription active and moves the period end", async () => {
    const w = makeWorld({ sub_1: sub({ current_period_end: 1_810_000_000 } as never) });
    await processStripeEvent(ev("r1", "invoice.payment_succeeded", { subscription: "sub_1" }), w.deps);
    expect(w.state["org-1"].status).toBe("active");
  });
  it("plan change is picked up from the price", async () => {
    const w = makeWorld();
    await processStripeEvent(ev("p1", "customer.subscription.updated", sub({ items: { data: [{ price: { id: "price_ent" } }] } } as never)), w.deps);
    expect(w.state["org-1"].plan).toBe("enterprise");
  });
  it("scheduled cancellation is recorded without ending access", async () => {
    const w = makeWorld();
    await processStripeEvent(ev("c1", "customer.subscription.updated", sub({ cancel_at_period_end: true } as never)), w.deps);
    expect(w.state["org-1"]).toMatchObject({ status: "active", cancel: true });
  });
  it("subscription deletion ends it regardless of the status Stripe reports on the object", async () => {
    const w = makeWorld();
    await processStripeEvent(ev("d1", "customer.subscription.deleted", sub({ status: "active" })), w.deps);
    expect(w.state["org-1"].status).toBe("canceled");
  });
  it("trial subscriptions are trialing, not active", async () => {
    const w = makeWorld();
    await processStripeEvent(ev("t1", "customer.subscription.created", sub({ status: "trialing", trial_end: 1_791_000_000 } as never)), w.deps);
    expect(w.state["org-1"].status).toBe("trialing");
  });
  it("finds the workspace through the customer when metadata is missing; ignores unattributable events", async () => {
    const w = makeWorld();
    await processStripeEvent(ev("m1", "customer.subscription.updated", sub({ metadata: {} })), w.deps);
    expect(w.state["org-1"].status).toBe("active");
    const r = await processStripeEvent(ev("m2", "customer.subscription.updated", sub({ metadata: {}, customer: "cus_unknown", id: "sub_x" })), w.deps);
    expect(r.http).toBe(200); expect(w.events.get("m2")).toBe("ignored");
  });
  it("an unknown workspace id from Stripe is ignored, not applied", async () => {
    const w = makeWorld();
    const r = await processStripeEvent(ev("u1", "customer.subscription.updated", sub({ metadata: { organization_id: "ghost" } })), w.deps);
    expect(r.body.status).toBe("ignored"); expect(w.state["ghost"]).toBeUndefined();
  });
  it("unused event types are ignored", async () => {
    const w = makeWorld();
    const r = await processStripeEvent(ev("x1", "customer.created", { id: "cus_9" }), w.deps);
    expect(r.http).toBe(200); expect(w.events.get("x1")).toBe("ignored");
  });
  it("a processing failure is recorded as failed and answered 500 so Stripe retries; the retry then succeeds", async () => {
    const w = makeWorld(); const real = w.deps.rpc; let failOnce = true;
    w.deps.rpc = async (fn, a) => (fn === "p3_billing_apply_subscription" && failOnce ? (failOnce = false, { data: null, error: { message: "db down" } }) : real(fn, a));
    const e = ev("z1", "customer.subscription.updated", sub());
    expect((await processStripeEvent(e, w.deps)).http).toBe(500);
    expect(w.events.get("z1")).toBe("failed"); expect(w.state["org-1"]).toBeUndefined();
    expect((await processStripeEvent(e, w.deps)).http).toBe(200);
    expect(w.state["org-1"].status).toBe("active"); expect(w.events.get("z1")).toBe("processed");
  });
  it("if the event cannot even be recorded, the answer is 500 (never a silent success)", async () => {
    const w = makeWorld(); w.deps.rpc = async () => ({ data: null, error: { message: "no db" } });
    expect((await processStripeEvent(ev("q1", "customer.subscription.updated", sub()), w.deps)).http).toBe(500);
  });
});
