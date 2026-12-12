import { createClient } from "@/lib/supabase/server";

export type PublicNewsItem = { slug: string; title: string; summary: string; category: string; author_name: string | null; published_at: string; link_url: string | null; link_label: string | null };
export type PublicNewsArticle = PublicNewsItem & { body: string };
export type RibbonItem = { slug: string; title: string; category: string };

export const CATEGORY_LABELS: Record<string, string> = { product: "Product", release: "Release", security: "Security", maintenance: "Maintenance", announcement: "Announcement" };

/** Public reads go through narrow database functions that return published fields only. A failure shows nothing rather than breaking the page. */
export async function loadRibbon(): Promise<RibbonItem[]> {
  try { const supabase = await createClient(); const { data } = await supabase.rpc("p3_public_ribbon"); return (data ?? []) as RibbonItem[]; } catch { return []; }
}
export async function loadPublicNews(limit = 50): Promise<{ items: PublicNewsItem[]; error: boolean }> {
  try { const supabase = await createClient(); const { data, error } = await supabase.rpc("p3_public_news", { p_limit: limit }); return { items: (data ?? []) as PublicNewsItem[], error: !!error }; } catch { return { items: [], error: true }; }
}
export async function loadPublicArticle(slug: string): Promise<PublicNewsArticle | null> {
  try { const supabase = await createClient(); const { data } = await supabase.rpc("p3_public_news_item", { p_slug: slug }); return ((data ?? [])[0] as PublicNewsArticle) ?? null; } catch { return null; }
}
/** Only https links and same-site paths are ever rendered as links (the database enforces this too). */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  return /^(https:\/\/|\/(?!\/))/.test(url) ? url : null;
}
