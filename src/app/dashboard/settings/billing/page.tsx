import { getOrgContext } from "@/lib/supabase/org";
import { createClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { BillingCard, type BillingView } from "@/components/dashboard/BillingCard";
import { billingEnabled } from "@/lib/stripe/client";

export default async function BillingSettings({ searchParams }: { searchParams: { checkout?: string } }) {
  const ctx = await getOrgContext();
  if (!ctx?.org) return <EmptyState title="No organization" description="You're not part of an organization yet." />;
  const supabase = await createClient();
  const { data: ent, error } = await supabase.rpc("p3_entitlement", { p_org: ctx.org.id });
  const { data: billing } = await supabase.from("organization_billing").select("stripe_customer_id").eq("organization_id", ctx.org.id).maybeSingle();
  const e = (ent ?? {}) as Record<string, unknown>;
  const view: BillingView = {
    access: e.access === "read_only" ? "read_only" : "full",
    state: String(e.state ?? "not_billed"),
    reason: error ? "Billing status could not be read right now. Your access is not affected." : String(e.reason ?? ""),
    plan: (e.plan as string | null) ?? null,
    currentPeriodEnd: (e.current_period_end as string | null) ?? null,
    trialEnd: (e.trial_end as string | null) ?? null,
    cancelAtPeriodEnd: e.cancel_at_period_end === true,
    graceEndsAt: (e.grace_ends_at as string | null) ?? null,
    hasCustomer: !!billing?.stripe_customer_id,
  };
  return <BillingCard view={view} canManage={ctx.role === "owner" || ctx.role === "admin"} billingEnabled={billingEnabled()} notice={searchParams.checkout} />;
}
