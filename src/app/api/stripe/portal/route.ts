import { NextRequest, NextResponse } from "next/server";
import { getOrgContext } from "@/lib/supabase/org";
import { createClient } from "@/lib/supabase/server";
import { getStripe } from "@/lib/stripe/client";

/**
 * Opens the Stripe-hosted billing portal (payment methods, invoices, plan changes and cancellation are all handled by Stripe).
 * Authorization: only an owner or admin of the signed-in workspace. The Stripe customer is read from THIS workspace's billing record;
 * nothing about the customer or the workspace is accepted from the request, so one workspace cannot open another's portal.
 */
export async function POST(request: NextRequest) {
  const ctx = await getOrgContext();
  if (!ctx?.org) return NextResponse.json({ error: "Not signed in to an organization." }, { status: 401 });
  if (ctx.role !== "owner" && ctx.role !== "admin") return NextResponse.json({ error: "Only an owner or admin can manage billing." }, { status: 403 });
  const supabase = await createClient();
  const { data: billing } = await supabase.from("organization_billing").select("stripe_customer_id").eq("organization_id", ctx.org.id).maybeSingle();
  if (!billing?.stripe_customer_id) return NextResponse.json({ error: "This workspace has no billing account yet." }, { status: 404 });
  try {
    const session = await getStripe().billingPortal.sessions.create({ customer: billing.stripe_customer_id, return_url: `${request.nextUrl.origin}/dashboard/settings/billing` });
    return NextResponse.json({ url: session.url });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
