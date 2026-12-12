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
