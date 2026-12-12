import type { Metadata } from "next";
import { PublicShell } from "@/components/public/PublicChrome";

export const metadata: Metadata = { title: "Terms of service | Benve Control" };

/**
 * PLACEHOLDER. The owner must supply the approved text; none has been written here on purpose, because a policy is a
 * legal document and must not be invented by the software vendor. Until then this page says so plainly.
 */
export default function Page() {
  return (
    <PublicShell>
      <div className="mx-auto max-w-2xl px-6 py-10">
        <h1 className="font-display text-3xl font-bold tracking-tight">Terms of service</h1>
        <p role="note" className="mt-6 rounded-md border border-amber-900/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-300">
          This document has not been published yet. If you need it before signing up, please <a href="/contact" className="underline">contact us</a>.
        </p>
      </div>
    </PublicShell>
  );
}
