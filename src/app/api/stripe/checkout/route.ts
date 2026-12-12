import { NextRequest, NextResponse } from "next/server";
import { getOrgContext } from "@/lib/supabase/org";
import { createClient } from "@/lib/supabase/server";
import { billingEnabled, getStripe, PLAN_KEYS, priceIdForPlan } from "@/lib/stripe/client";

/**
 * Creates a Stripe-hosted Checkout Session for the CURRENT workspace. The workspace comes from the signed-in session, never from the request.
 * Safeguards: billing must be switched on by the owner (BILLING_ENABLED), only a workspace owner/admin may start it, a workspace that already
 * has a live subscription is sent to the billing portal instead of getting a second one, and no access is granted here: access follows
 * the subscription state that Stripe reports to the webhook.
 */
export async function POST(request: NextRequest) {
  if (!billingEnabled()) {
    return NextResponse.json({ error: "Online billing is not switched on yet. Please contact us to set up your subscription." }, { status: 503 });
  }
  const ctx = await getOrgContext();
  if (!ctx?.org) return NextResponse.json({ error: "Not signed in to an organization." }, { status: 401 });
  if (ctx.role !== "owner" && ctx.role !== "admin") return NextResponse.json({ error: "Only an owner or admin can manage billing." }, { status: 403 });

  const { plan } = await request.json().catch(() => ({ plan: null }));
  if (typeof plan !== "string" || !PLAN_KEYS.includes(plan)) return NextResponse.json({ error: "Choose a valid plan." }, { status: 400 });

  let priceId: string;
  try { priceId = priceIdForPlan(plan); } catch (err) { return NextResponse.json({ error: (err as Error).message }, { status: 500 }); }

  const supabase = await createClient();
  const { data: billing } = await supabase.from("organization_billing")
    .select("stripe_customer_id, stripe_subscription_id, billing_status").eq("organization_id", ctx.org.id).maybeSingle();
  if (billing?.stripe_subscription_id && ["active", "trialing", "past_due"].includes(billing.billing_status)) {
    return NextResponse.json({ error: "This workspace already has a subscription. Use Manage billing to change or cancel it." }, { status: 409 });
  }

  const origin = request.nextUrl.origin;
  try {
    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      customer: billing?.stripe_customer_id ?? undefined,
      client_reference_id: ctx.org.id,
      subscription_data: { metadata: { organization_id: ctx.org.id, plan } },
      success_url: `${origin}/dashboard/settings/billing?checkout=returned`,
      cancel_url: `${origin}/dashboard/settings/billing?checkout=cancelled`,
    });
    return NextResponse.json({ url: session.url });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
