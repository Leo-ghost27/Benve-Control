import Link from "next/link";
import type { Metadata } from "next";
import { PublicShell } from "@/components/public/PublicChrome";
import { CATEGORY_LABELS, loadPublicNews } from "@/lib/public/news";

export const metadata: Metadata = { title: "Product updates | Benve Control" };
export const dynamic = "force-dynamic";

export default async function NewsPage() {
  const { items, error } = await loadPublicNews();
  return (
    <PublicShell>
      <div className="mx-auto max-w-3xl px-6 py-10">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Product updates</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">What has changed in Benve Control</h1>
        <p className="mt-3 text-mute">Announcements about the product. These are not regulatory updates or compliance guidance.</p>
        {error && <p role="alert" className="mt-8 rounded-md border border-rose-900/60 bg-rose-950/30 px-4 py-3 text-sm text-rose-300">Updates could not be loaded right now. Please try again shortly.</p>}
        {!error && items.length === 0 && <p className="mt-8 rounded-md border border-line bg-panel px-4 py-6 text-sm text-mute">No updates have been published yet.</p>}
        <ul className="mt-8 space-y-4">
          {items.map((n) => (
            <li key={n.slug} className="rounded-xl border border-line bg-panel p-5">
              <p className="text-xs text-mute">{CATEGORY_LABELS[n.category] ?? n.category} · <time dateTime={n.published_at}>{new Date(n.published_at).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric" })}</time></p>
              <h2 className="mt-1 text-lg font-semibold"><Link href={`/news/${n.slug}`} className="hover:underline">{n.title}</Link></h2>
              <p className="mt-2 text-sm text-mute">{n.summary}</p>
            </li>
          ))}
        </ul>
      </div>
    </PublicShell>
  );
}
