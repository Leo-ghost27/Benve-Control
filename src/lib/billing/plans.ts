/**
 * Single source of truth for the public plan descriptions.
 *
 * - Feature lists describe only what is implemented. Monitoring is manual/import-based; readiness scores are planning
 *   indicators. Nothing here promises compliance, audit or regulatory outcomes.
 * - Prices are INDICATIVE LIST PRICES. They are not wired to Stripe: charging uses the Stripe price IDs configured on the
 *   server (STRIPE_PRICE_*). Until the owner approves prices and billing is switched on, the pricing page sends visitors to
 *   the contact form instead of a checkout.
 */
export type PublicPlan = { key: "starter" | "growth" | "enterprise"; name: string; audience: string; indicativePrice: string; features: string[]; featured: boolean };

export const PRICES_CONFIRMED = false;

export const PUBLIC_PLANS: PublicPlan[] = [
  {
    key: "starter", name: "Starter", audience: "Teams building a first SOX readiness programme", indicativePrice: "$499", featured: false,
    features: ["Process, risk and control register", "Test plans, sampling and evidence", "Exceptions and deficiency tracking", "Review and approval workflow", "One client workspace"],
  },
  {
    key: "growth", name: "Growth", audience: "Companies formalising ICFR ahead of a filing milestone", indicativePrice: "$1,299", featured: true,
    features: ["Everything in Starter", "ICFR report and SOX 302 certification support packs", "External auditor request and sharing hub", "Controls monitoring: manual entry and CSV import (no live system connectors)", "Readiness assessments and gap tracking (planning scores, not a determination)", "Reports with reviewer-approved snapshots"],
  },
  {
    key: "enterprise", name: "Enterprise", audience: "Groups with several legal entities", indicativePrice: "$2,499", featured: false,
    features: ["Everything in Growth", "Multi-entity questionnaires and reconciled group roll-up", "ITGC system inventory, control mapping and dependency impact review", "Operator console for firms managing several client workspaces"],
  },
];
