import type { Metadata } from "next";
import { PublicShell } from "@/components/public/PublicChrome";
import { submitContactAction } from "@/lib/actions/contact";

export const metadata: Metadata = { title: "Contact and demo requests | Benve Control" };
export const dynamic = "force-dynamic";

const field = "mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 text-sm text-paper focus:border-signal focus:outline-none focus-visible:ring-2 focus-visible:ring-signal";

export default function ContactPage({ searchParams }: { searchParams: { kind?: string; sent?: string; error?: string; plan?: string } }) {
  const kind = searchParams.kind === "demo" ? "demo" : "contact";
  return (
    <PublicShell>
      <div className="mx-auto max-w-2xl px-6 py-10">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">{kind === "demo" ? "Request a walkthrough" : "Contact"}</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">{kind === "demo" ? "Ask for a demo" : "Get in touch"}</h1>
        <p className="mt-3 text-mute">Tell us what you are working on. Your message is recorded for our team to read and answer by email. We do not send an automatic confirmation email.</p>

        {searchParams.sent ? (
          <div role="status" className="mt-8 rounded-xl border border-emerald-900/60 bg-emerald-950/30 p-5 text-sm text-emerald-300">
            <p className="font-semibold">Your request was recorded.</p>
            <p className="mt-1">Reference: <span className="font-mono">{searchParams.sent}</span>. A person reads every request; there is no automatic reply, so please keep this reference.</p>
          </div>
        ) : (
          <form action={submitContactAction} className="mt-8 space-y-4" noValidate={false}>
            {searchParams.error && <p role="alert" className="rounded-md border border-rose-900/60 bg-rose-950/30 px-4 py-3 text-sm text-rose-300">{searchParams.error}</p>}
            <input type="hidden" name="started" value={Date.now()} />
            <input type="hidden" name="plan" value={searchParams.plan ?? ""} />
            <fieldset className="flex gap-6 text-sm">
              <legend className="mb-1 text-sm text-mute">What do you need?</legend>
              <label className="flex items-center gap-2"><input type="radio" name="kind" value="contact" defaultChecked={kind === "contact"} /> A question</label>
              <label className="flex items-center gap-2"><input type="radio" name="kind" value="demo" defaultChecked={kind === "demo"} /> A demo</label>
            </fieldset>
            <div><label htmlFor="name" className="text-sm text-mute">Name</label><input id="name" name="name" required minLength={2} maxLength={120} autoComplete="name" className={field} /></div>
            <div><label htmlFor="email" className="text-sm text-mute">Work email</label><input id="email" name="email" type="email" required maxLength={254} autoComplete="email" className={field} /></div>
            <div><label htmlFor="company" className="text-sm text-mute">Company (optional)</label><input id="company" name="company" maxLength={160} autoComplete="organization" className={field} /></div>
            <div><label htmlFor="message" className="text-sm text-mute">Message</label><textarea id="message" name="message" rows={6} required minLength={10} maxLength={4000} className={field} /></div>
            {/* Honeypot: hidden from people and assistive technology; bots fill it in. */}
            <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", height: 0, overflow: "hidden" }}>
              <label htmlFor="website">Leave this field empty</label><input id="website" name="website" tabIndex={-1} autoComplete="off" />
            </div>
            <button type="submit" className="rounded-md bg-signal px-5 py-2.5 text-sm font-semibold text-white hover:bg-signal/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-signal">Send request</button>
            <p className="text-xs text-mute">We store your name, email, company and message to answer you. We keep only a salted hash of your network address, to limit abuse.</p>
          </form>
        )}
      </div>
    </PublicShell>
  );
}
