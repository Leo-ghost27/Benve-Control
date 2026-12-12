import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PUBLIC_PLANS, PRICES_CONFIRMED } from "@/lib/billing/plans";

/** Guard: the public site must not make claims the product cannot back up. Checks the actual page sources and plan copy. */
const pages = ["src/app/page.tsx", "src/app/pricing/page.tsx", "src/app/contact/page.tsx", "src/app/news/page.tsx", "src/lib/billing/plans.ts", "src/components/public/PublicChrome.tsx"];
const text = pages.map((p) => readFileSync(p, "utf8")).join("\n");
const copy = (PUBLIC_PLANS.flatMap((p) => [p.audience, ...p.features]).join("\n") + "\n" + text).toLowerCase();

describe("public site claims", () => {
  it("does not claim live/continuous monitoring, regulatory status, certifications, guarantees or testimonials", () => {
    for (const banned of ["occ readiness", "continuous controls monitoring", "real-time monitoring", "soc 2", "iso 27001", "certified", "guaranteed", "guarantees compliance", "regulator-approved", "testimonial", "trusted by", "customers include"]) {
      expect(copy.includes(banned), `public copy contains "${banned}"`).toBe(false);
    }
  });
  it("says monitoring is manual or import-based and that readiness scores are planning indicators", () => {
    expect(copy).toContain("manual");
    expect(copy).toContain("planning");
  });
  it("labels the landing-page control ledger as an illustrative sample", () => {
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain("Illustrative sample, not client data");
  });
  it("shows prices as indicative until the owner confirms them and billing is on", () => {
    expect(PRICES_CONFIRMED).toBe(false);
    const pricing = readFileSync("src/app/pricing/page.tsx", "utf8");
    expect(pricing).toContain("indicative");
    expect(pricing).not.toMatch(/Priority support/i);
  });
  it("never offers a fake card form on the public site", () => {
    expect(copy).not.toMatch(/card number|cvc|cvv/);
  });
});

describe("billing safety defaults", () => {
  it("paid subscriptions are off unless BILLING_ENABLED is explicitly true", async () => {
    const { billingEnabled } = await import("@/lib/stripe/client");
    const prev = process.env.BILLING_ENABLED;
    delete process.env.BILLING_ENABLED; expect(billingEnabled()).toBe(false);
    process.env.BILLING_ENABLED = "false"; expect(billingEnabled()).toBe(false);
    process.env.BILLING_ENABLED = "1"; expect(billingEnabled()).toBe(false);
    process.env.BILLING_ENABLED = "true"; expect(billingEnabled()).toBe(true);
    if (prev === undefined) delete process.env.BILLING_ENABLED; else process.env.BILLING_ENABLED = prev;
  });
  it("the webhook verifies the signature against the raw body and never trusts a redirect", () => {
    const route = readFileSync("src/app/api/stripe/webhook/route.ts", "utf8");
    expect(route).toContain("request.text()"); expect(route).toContain("constructEvent(body, signature, webhookSecret)");
    const checkout = readFileSync("src/app/api/stripe/checkout/route.ts", "utf8");
    expect(checkout).toContain("billingEnabled()");
    expect(checkout).not.toMatch(/billing_status['"]?\s*:\s*['"]active/);
  });
  it("the portal takes its customer from the signed-in workspace's own billing record, never from the request", () => {
    const portal = readFileSync("src/app/api/stripe/portal/route.ts", "utf8");
    expect(portal).toContain('.eq("organization_id", ctx.org.id)'); expect(portal).not.toMatch(/request\.json\(\)/);
  });
});
