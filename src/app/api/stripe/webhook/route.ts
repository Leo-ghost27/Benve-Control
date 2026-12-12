import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe, planForPriceId } from "@/lib/stripe/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { processStripeEvent } from "@/lib/stripe/process-event";

export const dynamic = "force-dynamic";

/**
 * Stripe webhook. The signature is verified against the RAW request body. Stripe is the only caller; there is no user session, so
 * the service-role client is used, and only through the p3_billing_* functions (which nothing else can call).
 * Processing rules live in src/lib/stripe/process-event.ts.
 */
export async function POST(request: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) return NextResponse.json({ error: "STRIPE_WEBHOOK_SECRET is not configured." }, { status: 500 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing stripe-signature header." }, { status: 400 });

  const body = await request.text();
  let event: Stripe.Event;
  const stripe = getStripe();
  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch {
    return NextResponse.json({ error: "Signature verification failed." }, { status: 400 });
  }

  const admin = createAdminClient();
  const outcome = await processStripeEvent(event, {
    rpc: async (fn, args) => { const r = await admin.rpc(fn, args); return { data: r.data, error: r.error ? { message: r.error.message } : null }; },
    retrieveSubscription: (id) => stripe.subscriptions.retrieve(id),
    planForPrice: planForPriceId,
  });
  return NextResponse.json(outcome.body, { status: outcome.http });
}
