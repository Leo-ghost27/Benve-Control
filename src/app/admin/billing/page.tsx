import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { activateBillingAction, reconcileBillingAction } from "@/lib/actions/billing-admin";

type Ev = { stripe_event_id: string; event_type: string; status: string; attempts: number; error: string | null; received_at: string; organization_id: string | null };
type Bill = { organization_id: string; plan: string | null; billing_status: string; billing_activated: boolean; stripe_subscription_id: string | null; current_period_end: string | null; cancel_at_period_end: boolean; past_due_since: string | null; organizations: { name: string } | { name: string }[] | null };
const field = "rounded-md border border-line bg-ink px-3 py-1.5 text-xs text-paper";
const btn = "rounded-md border border-line px-3 py-1.5 text-xs font-medium text-paper hover:border-signal";

export default async function AdminBillingPage({ searchParams }: { searchParams: { notice?: string; error?: string } }) {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) redirect("/dashboard");
  const [{ data: evs }, { data: bills }, { data: orgs }] = await Promise.all([
    supabase.from("billing_webhook_events").select("stripe_event_id, event_type, status, attempts, error, received_at, organization_id").order("received_at", { ascending: false }).limit(100),
    supabase.from("organization_billing").select("organization_id, plan, billing_status, billing_activated, stripe_subscription_id, current_period_end, cancel_at_period_end, past_due_since, organizations(name)").order("updated_at", { ascending: false }),
    supabase.from("organizations").select("id, name").order("name"),
  ]);
  const events = (evs ?? []) as Ev[]; const billing = (bills ?? []) as unknown as Bill[]; const orgList = (orgs ?? []) as { id: string; name: string }[];
  const failed = events.filter((e) => e.status === "failed");
  const nm = (b: Bill) => (Array.isArray(b.organizations) ? b.organizations[0]?.name : b.organizations?.name) ?? b.organization_id.slice(0, 8);
  return (
    <div className="mx-auto max-w-5xl p-8">
      <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-signal">Operator workspace</p>
      <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-paper">Billing operations</h1>
      <p className="mt-1 text-sm text-mute"><Link href="/admin" className="text-signal hover:underline">← Admin console</Link> · Billing status here comes from Stripe through the webhook. Creating or activating a workspace never charges anyone.</p>
      {searchParams.notice && <p role="status" className="mt-4 rounded-md border border-emerald-900/60 bg-emerald-950/30 px-4 py-2 text-sm text-emerald-300">{searchParams.notice}</p>}
      {searchParams.error && <p role="alert" className="mt-4 rounded-md border border-rose-900/60 bg-rose-950/30 px-4 py-2 text-sm text-rose-300">{searchParams.error}</p>}

      <section className="mt-6 rounded-xl border border-line bg-panel p-5" aria-labelledby="act-h">
        <h2 id="act-h" className="text-sm font-semibold text-paper">Activate billing for a workspace</h2>
        <p className="mt-1 text-xs text-mute">Marks the workspace as billed. The client must still subscribe (or you set it up in Stripe). From then on a cancelled or long-overdue subscription makes the workspace read-only (records stay readable).</p>
        <form action={activateBillingAction} className="mt-3 flex flex-wrap items-end gap-2">
          <select name="org" required aria-label="Workspace" className={field}><option value="">Choose workspace…</option>{orgList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          <select name="plan" aria-label="Plan" className={field}><option value="">Plan (optional)</option><option value="starter">Starter</option><option value="growth">Growth</option><option value="enterprise">Enterprise</option></select>
          <button className={btn} type="submit">Activate billing</button>
        </form>
      </section>

      <section className="mt-6" aria-labelledby="reg-h">
        <h2 id="reg-h" className="text-sm font-semibold text-paper">Workspace billing ({billing.length})</h2>
        {billing.length === 0 ? <p className="mt-2 text-sm text-mute">No workspace has billing activated yet.</p> : (
          <ul className="mt-3 space-y-2">
            {billing.map((b) => (
              <li key={b.organization_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel p-4 text-sm">
                <div><p className="text-paper">{nm(b)}</p><p className="text-xs text-mute">{b.billing_activated ? "Billing activated" : "Not activated"} · {b.plan ?? "no plan"} · <span className="uppercase">{b.billing_status}</span>{b.cancel_at_period_end ? " · cancels at period end" : ""}{b.current_period_end ? ` · period ends ${b.current_period_end}` : ""}{b.past_due_since ? ` · past due since ${b.past_due_since.slice(0, 10)}` : ""}</p></div>
                {b.stripe_subscription_id && <form action={reconcileBillingAction}><input type="hidden" name="org" value={b.organization_id} /><button className={btn} type="submit">Reconcile with Stripe</button></form>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8" aria-labelledby="ev-h">
        <h2 id="ev-h" className="text-sm font-semibold text-paper">Stripe webhook events {failed.length > 0 && <span className="ml-2 rounded-full bg-rose-900/60 px-2 py-0.5 text-xs text-rose-300">{failed.length} failed</span>}</h2>
        <p className="mt-1 text-xs text-mute">A failed event is retried automatically by Stripe. If it keeps failing, fix the cause and use “Reconcile with Stripe” above. No card or customer details are stored here.</p>
        {events.length === 0 ? <p className="mt-2 text-sm text-mute">No events received yet.</p> : (
          <ul className="mt-3 space-y-1 text-xs">
            {[...failed, ...events.filter((e) => e.status !== "failed")].map((e) => (
              <li key={e.stripe_event_id} className={`rounded-md border px-3 py-2 ${e.status === "failed" ? "border-rose-900/60 bg-rose-950/20" : "border-line bg-panel"}`}>
                <span className="font-mono text-paper">{e.event_type}</span> · <span className="uppercase">{e.status}</span> · attempts {e.attempts} · {new Date(e.received_at).toISOString().slice(0, 16).replace("T", " ")} UTC{e.error ? <span className="block text-rose-300">{e.error}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
