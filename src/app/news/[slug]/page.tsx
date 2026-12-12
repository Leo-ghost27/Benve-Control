import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PublicShell } from "@/components/public/PublicChrome";
import { NewsArticleView } from "@/components/public/NewsArticleView";
import { loadPublicArticle } from "@/lib/public/news";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const a = await loadPublicArticle(params.slug);
  return { title: a ? `${a.title} | Benve Control` : "Update not found | Benve Control" };
}

export default async function NewsArticlePage({ params }: { params: { slug: string } }) {
  const item = await loadPublicArticle(params.slug);
  if (!item) notFound();
  return (
    <PublicShell>
      <div className="mx-auto max-w-3xl px-6 py-10">
        <p className="mb-6"><Link href="/news" className="text-sm text-signal hover:underline">← All updates</Link></p>
        <NewsArticleView item={item} />
      </div>
    </PublicShell>
  );
}
