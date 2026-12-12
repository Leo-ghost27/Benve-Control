import Link from "next/link";
import type { Metadata } from "next";
import { PublicShell } from "@/components/public/PublicChrome";
import { PRICES_CONFIRMED, PUBLIC_PLANS } from "@/lib/billing/plans";

export const metadata: Metadata = { title: "Pricing | Benve Control" };

export default function PricingPage() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-6xl px-6 py-10">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Pricing</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">Plans</h1>
        <p role="note" className="mt-3 max-w-2xl text-sm text-mute">
          {PRICES_CONFIRMED
            ? "Prices are per month."
            : "Indicative list prices per month. Online checkout is not switched on yet: tell us which plan you want and we will confirm the price and set you up."}
        </p>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {PUBLIC_PLANS.map((plan) => (
            <section key={plan.key} aria-labelledby={`plan-${plan.key}`} className={`flex flex-col rounded-xl border p-6 ${plan.featured ? "border-signal bg-panel" : "border-line bg-panel"}`}>
              <h2 id={`plan-${plan.key}`} className="font-display text-xl font-bold">{plan.name}</h2>
              <p className="mt-1 text-sm text-mute">{plan.audience}</p>
              <p className="mt-5 font-display text-4xl font-bold">{plan.indicativePrice}<span className="text-base font-normal text-mute"> / month{PRICES_CONFIRMED ? "" : " (indicative)"}</span></p>
              <ul className="mt-6 flex-1 space-y-2 text-sm text-paper/90">
                {plan.features.map((f) => <li key={f} className="flex gap-2"><span aria-hidden="true" className="text-signal">✓</span><span>{f}</span></li>)}
              </ul>
              <Link href={`/contact?kind=demo&plan=${plan.key}`} className={`mt-8 rounded-md px-4 py-2.5 text-center text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-signal ${plan.featured ? "bg-signal text-white hover:bg-signal/90" : "border border-line text-paper hover:border-signal"}`}>
                Ask about {plan.name}
              </Link>
            </section>
          ))}
        </div>
        <p className="mt-8 text-xs text-mute">Feature lists describe what is implemented today. Plans do not guarantee any compliance, audit or regulatory outcome. Taxes, contract terms and any usage limits are confirmed in writing before you are charged.</p>
      </div>
    </PublicShell>
  );
}
