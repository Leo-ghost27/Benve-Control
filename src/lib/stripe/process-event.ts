import type Stripe from "stripe";

/**
 * Stripe webhook event processing. Pure logic with injected dependencies so it can be tested without Stripe or a database.
 *
 * Rules enforced here:
 *  - every event id is claimed once in the database (duplicates are acknowledged, in-flight ones are retried by Stripe);
 *  - paid access is derived ONLY from Stripe's subscription object (never from "checkout completed" alone, never from a redirect);
 *  - state is applied through a database function that refuses anything older than what is stored (no stale overwrites);
 *  - failures are recorded and answered with a 500 so Stripe retries; an event we cannot attribute to a workspace is "ignored", not "failed".
 */
export type RpcResult = { data: unknown; error: { message: string } | null };
export type BillingDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
  retrieveSubscription: (id: string) => Promise<Stripe.Subscription>;
  planForPrice: (priceId: string | null) => string | null;
};
export type Outcome = { http: number; body: Record<string, unknown> };

export function mapStripeStatus(status: string): "none" | "trialing" | "active" | "past_due" | "canceled" {
  switch (status) {
    case "trialing": return "trialing";
    case "active": return "active";
    case "past_due": case "unpaid": return "past_due";
    case "canceled": case "incomplete_expired": return "canceled";
    default: return "none"; // incomplete, paused: no paid access until Stripe says active/trialing
  }
}

const iso = (secs: number) => new Date(secs * 1000).toISOString();
const dateOnly = (secs?: number | null) => (secs ? new Date(secs * 1000).toISOString().slice(0, 10) : null);
const objectId = (e: Stripe.Event) => String((e.data.object as { id?: string }).id ?? "");

function invoiceSubscriptionId(inv: Record<string, unknown>): string | null {
  const direct = inv.subscription;
  if (typeof direct === "string") return direct;
  if (direct && typeof direct === "object" && typeof (direct as { id?: unknown }).id === "string") return (direct as { id: string }).id;
  const parent = inv.parent as { subscription_details?: { subscription?: unknown } } | undefined;
  const nested = parent?.subscription_details?.subscription;
  return typeof nested === "string" ? nested : null;
}

type Step = { status: "processed" | "ignored"; org: string | null; note: string };

async function applySubscription(sub: Stripe.Subscription, eventCreated: number, deps: BillingDeps, orgHint: string | null, forceStatus?: "canceled"): Promise<Step> {
  const customer = typeof sub.customer === "string" ? sub.customer : (sub.customer as { id?: string } | null)?.id ?? null;
  let org: string | null = orgHint || (sub.metadata?.organization_id ?? null);
  if (!org) {
    const found = await deps.rpc("p3_billing_org_for_customer", { p_customer: customer, p_subscription: sub.id });
    if (found.error) throw new Error(found.error.message);
    org = (found.data as string | null) ?? null;
  }
  if (!org) return { status: "ignored", org: null, note: "No workspace is linked to this subscription." };
  const item = sub.items?.data?.[0];
  const priceId = item?.price?.id ?? null;
  const subAny = sub as unknown as { current_period_end?: number; trial_end?: number | null; cancel_at_period_end?: boolean };
  const periodEnd = subAny.current_period_end ?? (item as unknown as { current_period_end?: number } | undefined)?.current_period_end ?? null;
  const res = await deps.rpc("p3_billing_apply_subscription", {
    p_event_created: iso(eventCreated), p_org: org, p_customer: customer, p_subscription: sub.id,
    p_status: forceStatus ?? mapStripeStatus(sub.status), p_plan: deps.planForPrice(priceId) ?? sub.metadata?.plan ?? null, p_price_id: priceId,
    p_period_end: dateOnly(periodEnd), p_trial_end: dateOnly(subAny.trial_end ?? null), p_cancel_at_period_end: !!subAny.cancel_at_period_end,
  });
  if (res.error) throw new Error(res.error.message);
  if (res.data === "unknown_org") return { status: "ignored", org: null, note: "The workspace named by Stripe does not exist." };
  return { status: "processed", org, note: res.data === "stale" ? "Skipped: older than the stored state." : "Applied." };
}

async function handle(event: Stripe.Event, deps: BillingDeps): Promise<Step> {
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object as Stripe.Checkout.Session;
      const subId = typeof s.subscription === "string" ? s.subscription : (s.subscription as { id?: string } | null)?.id;
      if (s.mode !== "subscription" || !subId) return { status: "ignored", org: null, note: "Not a subscription checkout." };
      // Do not trust the checkout alone: ask Stripe for the subscription's real status (an unpaid or incomplete one grants nothing).
      return applySubscription(await deps.retrieveSubscription(subId), event.created, deps, s.client_reference_id ?? null);
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
      return applySubscription(event.data.object as Stripe.Subscription, event.created, deps, null);
    case "customer.subscription.deleted":
      return applySubscription(event.data.object as Stripe.Subscription, event.created, deps, null, "canceled");
    case "invoice.paid":
    case "invoice.payment_succeeded":
    case "invoice.payment_failed": {
      const subId = invoiceSubscriptionId(event.data.object as unknown as Record<string, unknown>);
      if (!subId) return { status: "ignored", org: null, note: "Invoice is not for a subscription." };
      return applySubscription(await deps.retrieveSubscription(subId), event.created, deps, null);
    }
    default:
      return { status: "ignored", org: null, note: `Event type ${event.type} is not used.` };
  }
}

export async function processStripeEvent(event: Stripe.Event, deps: BillingDeps): Promise<Outcome> {
  const claim = await deps.rpc("p3_billing_claim_event", { p_event_id: event.id, p_type: event.type, p_created: iso(event.created), p_object_ref: objectId(event) });
  if (claim.error) return { http: 500, body: { error: "Could not record the event." } };
  if (claim.data === "duplicate") return { http: 200, body: { received: true, duplicate: true } };
  if (claim.data === "in_progress") return { http: 409, body: { error: "Event is being processed; retry." } };
  try {
    const step = await handle(event, deps);
    const fin = await deps.rpc("p3_billing_finish_event", { p_event_id: event.id, p_status: step.status, p_org: step.org, p_error: step.status === "ignored" ? step.note : null });
    if (fin.error) throw new Error(fin.error.message);
    return { http: 200, body: { received: true, status: step.status } };
  } catch (err) {
    const message = (err as Error).message ?? "Unknown error";
    await deps.rpc("p3_billing_finish_event", { p_event_id: event.id, p_status: "failed", p_org: null, p_error: message }).catch(() => undefined);
    return { http: 500, body: { error: "Event processing failed; it will be retried." } };
  }
}

/** Operator reconcile: apply Stripe's CURRENT subscription state to a workspace (newest-wins like any event, stamped "now"). */
export async function reconcileSubscription(sub: Stripe.Subscription, org: string, deps: BillingDeps): Promise<Step> {
  return applySubscription(sub, Math.floor(Date.now() / 1000), deps, org);
}
