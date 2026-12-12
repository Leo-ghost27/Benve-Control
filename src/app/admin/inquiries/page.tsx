import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { setContactStatusAction } from "@/lib/actions/news";

type Row = { id: string; kind: string; name: string; email: string; company: string | null; message: string; status: string; notify_status: string; internal_note: string | null; created_at: string };
const btn = "rounded-md border border-line px-3 py-1.5 text-xs font-medium text-paper hover:border-signal";

export default async function InquiriesPage({ searchParams }: { searchParams: { status?: string; notice?: string; error?: string } }) {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) redirect("/dashboard");
  const status = ["received", "in_progress", "answered", "closed", "spam"].includes(searchParams.status ?? "") ? searchParams.status! : "";
  let q = supabase.from("contact_requests").select("*").order("created_at", { ascending: false }).limit(200);
  if (status) q = q.eq("status", status); else q = q.neq("status", "spam");
  const { data, error } = await q;
  const rows = (data ?? []) as Row[];
  return (
    <div className="mx-auto max-w-5xl p-8">
      <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-signal">Operator workspace</p>
      <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-paper">Contact and demo requests</h1>
      <p className="mt-1 text-sm text-mute"><Link href="/admin" className="text-signal hover:underline">← Admin console</Link> · Requests are stored here; <strong>no email notification is sent</strong> (no mail provider is configured), so check this page regularly.</p>
      {searchParams.notice && <p role="status" className="mt-4 rounded-md border border-emerald-900/60 bg-emerald-950/30 px-4 py-2 text-sm text-emerald-300">{searchParams.notice}</p>}
      {(searchParams.error || error) && <p role="alert" className="mt-4 rounded-md border border-rose-900/60 bg-rose-950/30 px-4 py-2 text-sm text-rose-300">{searchParams.error ?? error?.message}</p>}
      <nav aria-label="Filter" className="mt-4 flex gap-2 text-xs">
        {[["", "Open (not spam)"], ["received", "Received"], ["in_progress", "In progress"], ["answered", "Answered"], ["closed", "Closed"], ["spam", "Filtered as spam"]].map(([v, l]) => (
          <Link key={v} href={v ? `/admin/inquiries?status=${v}` : "/admin/inquiries"} className={`${btn} ${status === v ? "border-signal" : ""}`}>{l}</Link>
        ))}
      </nav>
      {rows.length === 0 ? <p className="mt-6 text-sm text-mute">No requests.</p> : (
        <ul className="mt-4 space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-panel p-4">
              <p className="text-xs text-mute">{r.kind === "demo" ? "Demo request" : "Question"} · {new Date(r.created_at).toISOString().slice(0, 16).replace("T", " ")} UTC · <span className="uppercase">{r.status}</span> · ref {r.id.replace(/-/g, "").slice(0, 8).toUpperCase()}</p>
              <p className="mt-1 text-paper">{r.name} · <a className="text-signal underline" href={`mailto:${r.email}`}>{r.email}</a>{r.company ? ` · ${r.company}` : ""}</p>
              <p className="mt-2 whitespace-pre-wrap text-sm text-paper/90">{r.message}</p>
              {r.internal_note && <p className="mt-2 text-xs text-mute">Note: {r.internal_note}</p>}
              <form action={setContactStatusAction} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={r.id} />
                <input name="note" placeholder="Internal note (optional)" aria-label="Internal note" className="rounded-md border border-line bg-ink px-3 py-1.5 text-xs text-paper" />
                {["in_progress", "answered", "closed", "spam"].map((s) => <button key={s} name="status" value={s} className={btn} type="submit">Mark {s.replace("_", " ")}</button>)}
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
