"use client";

import { useState } from "react";

const plans = [
  { id: "starter", label: "Starter" },
  { id: "growth", label: "Growth" },
  { id: "enterprise", label: "Enterprise" },
];

export type BillingView = {
  access: "full" | "read_only";
  state: string;
  reason: string;
  plan: string | null;
  currentPeriodEnd: string | null;
  trialEnd: string | null;
  cancelAtPeriodEnd: boolean;
  graceEndsAt: string | null;
  hasCustomer: boolean;
};

const STATE_LABEL: Record<string, string> = { not_billed: "Not billed", none: "Awaiting first subscription", trialing: "Trial", active: "Active", past_due: "Payment past due", canceled: "Cancelled" };
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric" }) : null);

export function BillingCard({ view, canManage, billingEnabled, notice }: { view: BillingView; canManage: boolean; billingEnabled: boolean; notice?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go(path: string, body: unknown, key: string) {
    setError(null);
    setBusy(key);
    try {
      const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      window.location.href = data.url;
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }
  const btn = "rounded-md border border-line px-3 py-1.5 text-xs font-medium text-paper transition-colors hover:border-signal disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal";
  const subscribed = ["active", "trialing", "past_due"].includes(view.state);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-line bg-panel p-5" aria-labelledby="billing-h">
        <p id="billing-h" className="font-mono text-[11px] uppercase tracking-[0.15em] text-mute">Billing</p>
        {notice === "returned" && <p role="status" className="mt-2 rounded-md border border-sky-900/60 bg-sky-950/30 px-3 py-2 text-xs text-sky-300">Welcome back from checkout. Your plan updates when Stripe confirms the payment; this can take a minute. Refresh to check.</p>}
        {notice === "cancelled" && <p role="status" className="mt-2 rounded-md border border-line px-3 py-2 text-xs text-mute">Checkout was cancelled. Nothing was charged.</p>}
        <dl className="mt-3 grid gap-3 text-sm md:grid-cols-3">
          <div><dt className="text-xs text-mute">Plan</dt><dd className="text-paper">{view.plan ? view.plan[0].toUpperCase() + view.plan.slice(1) : "None"}</dd></div>
          <div><dt className="text-xs text-mute">Status</dt><dd className="text-paper">{STATE_LABEL[view.state] ?? view.state}</dd></div>
          <div><dt className="text-xs text-mute">Workspace access</dt><dd className={view.access === "read_only" ? "text-amber-300" : "text-paper"}>{view.access === "read_only" ? "Read-only" : "Full"}</dd></div>
          {view.trialEnd && view.state === "trialing" && <div><dt className="text-xs text-mute">Trial ends</dt><dd className="text-paper">{fmt(view.trialEnd)}</dd></div>}
          {view.currentPeriodEnd && subscribed && <div><dt className="text-xs text-mute">{view.cancelAtPeriodEnd ? "Access until (cancels then)" : "Next billing date"}</dt><dd className="text-paper">{fmt(view.currentPeriodEnd)}</dd></div>}
          {view.graceEndsAt && view.state === "past_due" && <div><dt className="text-xs text-mute">Grace period ends</dt><dd className="text-paper">{fmt(view.graceEndsAt)}</dd></div>}
        </dl>
        <p className="mt-3 text-xs text-mute">{view.reason}</p>
        {view.cancelAtPeriodEnd && <p className="mt-2 text-xs text-amber-300">This subscription is set to cancel at the end of the current period. Your records are kept; the workspace becomes read-only after that.</p>}
      </section>

      {canManage ? (
        <section className="rounded-xl border border-line bg-panel p-5" aria-label="Manage billing">
          {view.hasCustomer && (
            <div>
              <p className="text-sm text-paper">Payment methods, invoices, plan changes and cancellation are managed in Stripe&apos;s secure portal.</p>
              <button type="button" className={`${btn} mt-3`} disabled={busy !== null} onClick={() => go("/api/stripe/portal", {}, "portal")}>{busy === "portal" ? "Opening…" : "Manage billing and invoices"}</button>
            </div>
          )}
          {!subscribed && (
            <div className={view.hasCustomer ? "mt-5 border-t border-line pt-4" : ""}>
              {billingEnabled ? (
                <>
                  <p className="text-sm text-paper">Choose a plan. You will pay on Stripe&apos;s hosted checkout page; Benve never sees your card details.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {plans.map((p) => <button key={p.id} type="button" onClick={() => go("/api/stripe/checkout", { plan: p.id }, p.id)} disabled={busy !== null} className={btn}>{busy === p.id ? "Redirecting…" : `Subscribe to ${p.label}`}</button>)}
                  </div>
                </>
              ) : (
                <p className="text-sm text-mute">Online subscription is not switched on yet. <a className="text-signal underline" href="/contact?kind=demo">Contact us</a> to set up billing for this workspace.</p>
              )}
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-xs text-rose-400">{error}</p>}
        </section>
      ) : (
        <p className="text-xs text-mute">Only a workspace owner or admin can manage billing.</p>
      )}
    </div>
  );
}
