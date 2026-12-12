"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe, planForPriceId } from "@/lib/stripe/client";
import { reconcileSubscription } from "@/lib/stripe/process-event";

/** Platform-administrator billing actions. Authorization is re-checked here and again inside the database functions. */
const go = (q: Record<string, string>): never => redirect(`/admin/billing?${new URLSearchParams(q).toString()}`);

async function requireOperator() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_platform_admin");
  if (!data) go({ error: "Platform administrator access is required." });
  return supabase;
}

/** Explicit activation: marks a workspace as billed. It does not create a subscription or charge anyone. */
export async function activateBillingAction(fd: FormData) {
  const supabase = await requireOperator();
  const plan = String(fd.get("plan") ?? "") || null;
  const { error } = await supabase.rpc("p3_billing_activate", { p_org: String(fd.get("org") ?? ""), p_plan: plan });
  if (error) go({ error: error.message.split("\n")[0] });
  go({ notice: "Billing activated for the workspace. No subscription was created and nothing was charged." });
}

/** Repair: pull the workspace's subscription from Stripe and apply its current state. Safe to repeat. */
export async function reconcileBillingAction(fd: FormData) {
  const supabase = await requireOperator();
  const org = String(fd.get("org") ?? "");
  const { data: billing } = await supabase.from("organization_billing").select("stripe_subscription_id").eq("organization_id", org).maybeSingle();
  if (!billing?.stripe_subscription_id) go({ error: "This workspace has no Stripe subscription to reconcile." });
  try {
    const stripe = getStripe();
    const sub = await stripe.subscriptions.retrieve(billing!.stripe_subscription_id as string);
    const admin = createAdminClient();
    const step = await reconcileSubscription(sub, org, {
      rpc: async (fn, args) => { const r = await admin.rpc(fn, args); return { data: r.data, error: r.error ? { message: r.error.message } : null }; },
      retrieveSubscription: (id) => stripe.subscriptions.retrieve(id),
      planForPrice: planForPriceId,
    });
    go({ notice: `Reconciled with Stripe: ${step.note}` });
  } catch (err) {
    if ((err as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw err;
    go({ error: `Reconcile failed: ${(err as Error).message.slice(0, 160)}` });
  }
}
