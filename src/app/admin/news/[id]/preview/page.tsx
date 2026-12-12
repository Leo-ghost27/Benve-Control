import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { NewsArticleView } from "@/components/public/NewsArticleView";
import type { PublicNewsArticle } from "@/lib/public/news";

export default async function PreviewPage({ params }: { params: { id: string } }) {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) redirect("/dashboard");
  const { data } = await supabase.from("news_items").select("*").eq("id", params.id).maybeSingle();
  if (!data) notFound();
  const item: PublicNewsArticle = { slug: data.slug, title: data.title, summary: data.summary, body: data.body, category: data.category, author_name: data.author_name, published_at: data.publish_date ?? new Date().toISOString(), link_url: data.link_url, link_label: data.link_label };
  const live = data.status === "published" && data.publish_date && new Date(data.publish_date) <= new Date();
  return (
    <div className="min-h-screen bg-ink text-paper">
      <div className="border-b border-amber-900/60 bg-amber-950/30 px-6 py-3 text-sm text-amber-300">
        Preview. Status: <strong>{data.status}</strong>. {live ? "This item is live on the public site." : "This item is NOT visible to the public."} <Link href="/admin/news" className="ml-3 underline">Back to updates</Link>
      </div>
      <div className="mx-auto max-w-3xl px-6 py-10"><NewsArticleView item={item} /></div>
    </div>
  );
}
