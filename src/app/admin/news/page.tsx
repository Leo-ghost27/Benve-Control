import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { saveNewsAction, setNewsStatusAction } from "@/lib/actions/news";
import { CATEGORY_LABELS } from "@/lib/public/news";

type Item = {
  id: string; slug: string; title: string; summary: string; body: string; category: string; status: string; author_name: string | null; link_url: string | null;
  link_label: string | null; publish_date: string | null; show_in_ribbon: boolean; ribbon_order: number; ribbon_expires_at: string | null; updated_at: string;
};
const field = "mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 text-sm text-paper focus:border-signal focus:outline-none";
const btn = "rounded-md border border-line px-3 py-1.5 text-xs font-medium text-paper hover:border-signal";
const dt = (v: string | null) => (v ? new Date(v).toISOString().slice(0, 16) : "");
const NEXT: Record<string, string[]> = { draft: ["published", "archived"], published: ["unpublished", "archived"], unpublished: ["published", "draft", "archived"], archived: ["draft"] };

export default async function AdminNewsPage({ searchParams }: { searchParams: { edit?: string; notice?: string; error?: string } }) {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) redirect("/dashboard");
  const { data } = await supabase.from("news_items").select("*").order("updated_at", { ascending: false });
  const items = (data ?? []) as Item[];
  const editing = items.find((i) => i.id === searchParams.edit) ?? null;
  return (
    <div className="mx-auto max-w-5xl p-8">
      <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-signal">Operator workspace</p>
      <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-paper">Product updates and ribbon</h1>
      <p className="mt-1 text-sm text-mute"><Link href="/admin" className="text-signal hover:underline">← Admin console</Link> · Only published items with a publication date in the past appear on the public site. Times are UTC.</p>
      {searchParams.notice && <p role="status" className="mt-4 rounded-md border border-emerald-900/60 bg-emerald-950/30 px-4 py-2 text-sm text-emerald-300">{searchParams.notice}</p>}
      {searchParams.error && <p role="alert" className="mt-4 rounded-md border border-rose-900/60 bg-rose-950/30 px-4 py-2 text-sm text-rose-300">{searchParams.error}</p>}

      <form action={saveNewsAction} className="mt-6 grid gap-3 rounded-xl border border-line bg-panel p-5 md:grid-cols-2">
        <h2 className="text-sm font-semibold text-paper md:col-span-2">{editing ? `Edit: ${editing.title}` : "New update (saved as a draft)"}</h2>
        {editing && <input type="hidden" name="id" value={editing.id} />}
        <div><label htmlFor="title" className="text-xs text-mute">Title</label><input id="title" name="title" required maxLength={160} defaultValue={editing?.title ?? ""} className={field} /></div>
        <div><label htmlFor="slug" className="text-xs text-mute">Web address (lowercase, dashes; blank = from title)</label><input id="slug" name="slug" defaultValue={editing?.slug ?? ""} className={field} /></div>
        <div className="md:col-span-2"><label htmlFor="summary" className="text-xs text-mute">Summary (shown in lists and the ribbon page; 10-400 characters)</label><input id="summary" name="summary" maxLength={400} defaultValue={editing?.summary ?? ""} className={field} /></div>
        <div className="md:col-span-2"><label htmlFor="body" className="text-xs text-mute">Body (plain text; blank line = new paragraph; HTML is not interpreted)</label><textarea id="body" name="body" rows={8} defaultValue={editing?.body ?? ""} className={field} /></div>
        <div><label htmlFor="category" className="text-xs text-mute">Category</label>
          <select id="category" name="category" defaultValue={editing?.category ?? "product"} className={field}>{Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label htmlFor="author" className="text-xs text-mute">Author</label><input id="author" name="author" defaultValue={editing?.author_name ?? ""} className={field} /></div>
        <div><label htmlFor="link_url" className="text-xs text-mute">Optional link (https:// or a /path)</label><input id="link_url" name="link_url" defaultValue={editing?.link_url ?? ""} className={field} /></div>
        <div><label htmlFor="link_label" className="text-xs text-mute">Link text</label><input id="link_label" name="link_label" defaultValue={editing?.link_label ?? ""} className={field} /></div>
        <div><label htmlFor="publish_date" className="text-xs text-mute">Publication date (UTC; blank = when published)</label><input id="publish_date" name="publish_date" type="datetime-local" defaultValue={dt(editing?.publish_date ?? null)} className={field} /></div>
        <div className="flex items-end gap-2"><input id="show_in_ribbon" name="show_in_ribbon" type="checkbox" defaultChecked={editing?.show_in_ribbon ?? false} /><label htmlFor="show_in_ribbon" className="text-sm text-paper">Show in the news ribbon</label></div>
        <div><label htmlFor="ribbon_order" className="text-xs text-mute">Ribbon order (lower first)</label><input id="ribbon_order" name="ribbon_order" type="number" defaultValue={editing?.ribbon_order ?? 100} className={field} /></div>
        <div><label htmlFor="ribbon_expires_at" className="text-xs text-mute">Ribbon expiry (UTC, optional)</label><input id="ribbon_expires_at" name="ribbon_expires_at" type="datetime-local" defaultValue={dt(editing?.ribbon_expires_at ?? null)} className={field} /></div>
        <div className="flex gap-2 md:col-span-2">
          <button type="submit" className="rounded-md bg-signal px-4 py-2 text-sm font-semibold text-white hover:bg-signal/90">Save</button>
          {editing && <Link href="/admin/news" className={btn}>Cancel</Link>}
        </div>
      </form>

      <h2 className="mt-8 text-sm font-semibold text-paper">All updates ({items.length})</h2>
      {items.length === 0 ? <p className="mt-2 text-sm text-mute">Nothing yet.</p> : (
        <ul className="mt-3 space-y-3">
          {items.map((i) => (
            <li key={i.id} className="rounded-xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-medium text-paper">{i.title}</p><p className="text-xs text-mute">/{i.slug} · {CATEGORY_LABELS[i.category]} · <span className="uppercase">{i.status}</span>{i.show_in_ribbon ? " · in ribbon" : ""}{i.publish_date ? ` · ${new Date(i.publish_date).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}</p></div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/news/${i.id}/preview`} className={btn}>Preview</Link>
                  <Link href={`/admin/news?edit=${i.id}`} className={btn}>Edit</Link>
                  {NEXT[i.status].map((s) => (
                    <form key={s} action={setNewsStatusAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="status" value={s} /><button type="submit" className={btn}>{s === "published" ? "Publish" : s === "unpublished" ? "Unpublish" : s === "archived" ? "Archive" : "Return to draft"}</button></form>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
