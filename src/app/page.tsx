import { NewsRibbon, PublicFooter } from "@/components/public/PublicChrome";
const ledger = [
  {
    id: "CTRL-014",
    framework: "SOX 404",
    name: "Access review",
    status: "Cleared",
  },
  {
    id: "CTRL-021",
    framework: "ICFR",
    name: "Change management",
    status: "In review",
  },
  {
    id: "CTRL-032",
    framework: "SOX 404",
    name: "Third-party risk",
    status: "Cleared",
  },
  {
    id: "CTRL-045",
    framework: "SOX 404",
    name: "Segregation of duties",
    status: "Scheduled",
  },
] as const;

const statusStyles: Record<string, string> = {
  Cleared: "bg-emerald-400",
  "In review": "bg-amber-400",
  Scheduled: "bg-mute",
};

export default function Home() {
  return (
    <>
    <NewsRibbon />
    <main className="min-h-screen">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <span className="font-display text-lg font-bold tracking-tight">
          Benve Control
        </span>
        <div className="flex items-center gap-4">
          <a
            href="/pricing"
            className="text-sm font-medium text-mute transition-colors hover:text-paper"
          >
            Pricing
          </a>
          <a
            href="/login"
            className="rounded-md border border-line px-4 py-2 text-sm font-semibold text-paper transition-colors hover:border-signal"
          >
            Log in
          </a>
        </div>
      </div>
      <div className="mx-auto flex max-w-6xl flex-col gap-16 px-6 pb-20 pt-4 md:pb-28 lg:flex-row lg:items-center lg:gap-12">
        {/* Hero */}
        <div className="flex-1">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">
            Compliance infrastructure
          </p>
          <h1 className="mt-5 font-display text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
            Benve Control
          </h1>
          <p className="mt-6 max-w-xl text-xl font-medium text-paper/90 sm:text-2xl">
            Internal-control work, organised in one place
          </p>
          <p className="mt-4 max-w-lg text-base text-mute sm:text-lg">
            Workflow software for SOX 404 / ICFR readiness: risks and controls, testing, evidence, deficiencies, review and reporting. It supports your team and your auditors; it does not give audit, legal or regulatory advice.
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-4">
            <a
              href="/login"
              className="rounded-md bg-signal px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-signal/90"
            >
              Go to Your Workspace
            </a>
            <a
              href="/pricing"
              className="rounded-md border border-line px-5 py-3 text-sm font-semibold text-paper transition-colors hover:border-signal"
            >
              View Pricing
            </a>
          </div>
        </div>

        {/* Signature element: control ledger */}
        <div
          id="ledger"
          className="w-full flex-1 rounded-xl border border-line bg-panel p-2 shadow-2xl shadow-black/40 lg:max-w-md"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="font-mono text-xs uppercase tracking-[0.15em] text-mute">
              Control ledger
            </span>
            <span className="font-mono text-xs text-mute">Illustrative sample, not client data</span>
          </div>
          <ul>
            {ledger.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 last:border-b-0"
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${statusStyles[item.status]}`}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-medium text-paper">
                      {item.name}
                    </p>
                    <p className="font-mono text-xs text-mute">
                      {item.id} · {item.framework}
                    </p>
                  </div>
                </div>
                <span className="whitespace-nowrap font-mono text-xs text-mute">
                  {item.status}
                </span>
              </li>
            ))}
          </ul>
          <div className="border-t border-line px-4 py-3 text-center">
            <a
              href="/login"
              className="font-mono text-xs uppercase tracking-[0.1em] text-signal hover:text-signal/80"
            >
              Open your workspace →
            </a>
          </div>
        </div>
      </div>

      {/* Features — the real, built modules */}
      <div className="mx-auto max-w-6xl px-6 pb-24">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">
          Everything you need for a credible SOX/ICFR programme
        </p>
        <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          One workspace, from risk register to external audit
        </h2>
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              title: "Risk & Control Framework",
              body: "Build a risk register and control matrix your auditors can follow.",
            },
            {
              title: "Testing & Sampling",
              body: "Document sample rationale, selection, results, and exception response.",
            },
            {
              title: "Deficiency Severity & Aggregation",
              body: "Evaluate likelihood, magnitude, compensating controls, and aggregation.",
            },
            {
              title: "Controlled Deficiency Communications",
              body: "Draft, approve, and issue communications to management and governance.",
            },
            {
              title: "ICFR Report & SOX 302 Certification",
              body: "Draft management's annual ICFR report and CEO/CFO certification pack.",
            },
            {
              title: "External Auditor Coordination",
              body: "Share only approved records with your external auditor, track their requests and your responses.",
            },
            {
              title: "Controls Monitoring (manual and import-based)",
              body: "Record, import and investigate control alerts with owners, follow-ups and trends. Entry is manual or by CSV; there are no live system connectors.",
            },
            {
              title: "Readiness Assessments",
              body: "Score readiness against a versioned checklist, track gaps and a remediation roadmap. Scores are planning indicators, not a determination of filer status or IPO readiness.",
            },
            {
              title: "Multi-Entity & ITGC Depth",
              body: "Roll up ICFR across legal entities, with ITGC system inventory, control mapping and dependency impact review.",
            },
          ].map((f) => (
            <div key={f.title} className="rounded-xl border border-line bg-panel p-5">
              <p className="text-sm font-semibold text-paper">{f.title}</p>
              <p className="mt-2 text-sm text-mute">{f.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap gap-4">
          <a
            href="/login"
            className="rounded-md bg-signal px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-signal/90"
          >
            Go to Your Workspace
          </a>
          <a
            href="/pricing"
            className="rounded-md border border-line px-5 py-3 text-sm font-semibold text-paper transition-colors hover:border-signal"
          >
            View Pricing
          </a>
        </div>
      </div>
    </main>
    <PublicFooter />
    </>
  );
}
