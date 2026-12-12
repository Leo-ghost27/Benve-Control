"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Platform-administrator actions for news and inquiries. The database enforces who may do what; these only report the result. */
const toIso = (v: FormDataEntryValue | null): string | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const d = new Date(s.length === 16 ? `${s}:00Z` : `${s}Z`);   // datetime-local values are entered and shown as UTC
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const slugify = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const go = (path: string, q: Record<string, string>): never => redirect(`${path}?${new URLSearchParams(q).toString()}`);
const clean = (m: string) => m.split("\n")[0].slice(0, 200);

export async function saveNewsAction(fd: FormData) {
  const supabase = await createClient();
  const id = String(fd.get("id") ?? "") || null;
  const title = String(fd.get("title") ?? "");
  const slug = String(fd.get("slug") ?? "").trim() || slugify(title);
  const { data, error } = await supabase.rpc("p3_news_save", {
    p_id: id, p_slug: slug, p_title: title, p_summary: String(fd.get("summary") ?? ""), p_body: String(fd.get("body") ?? ""),
    p_category: String(fd.get("category") ?? "product"), p_author: String(fd.get("author") ?? ""), p_link_url: String(fd.get("link_url") ?? ""),
    p_link_label: String(fd.get("link_label") ?? ""), p_show_in_ribbon: fd.get("show_in_ribbon") === "on",
    p_ribbon_order: Number(fd.get("ribbon_order") ?? 100) || 100, p_ribbon_expires_at: toIso(fd.get("ribbon_expires_at")), p_publish_date: toIso(fd.get("publish_date")),
  });
  if (error) go("/admin/news", { ...(id ? { edit: id } : {}), error: clean(error.message) });
  go("/admin/news", { edit: String(data), notice: "Saved as a draft or updated. Publishing is a separate step." });
}

export async function setNewsStatusAction(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("p3_news_set_status", { p_id: String(fd.get("id") ?? ""), p_status: String(fd.get("status") ?? "") });
  if (error) go("/admin/news", { error: clean(error.message) });
  go("/admin/news", { notice: `Status changed to ${String(fd.get("status"))}.` });
}

export async function setContactStatusAction(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("p3_contact_set_status", { p_id: String(fd.get("id") ?? ""), p_status: String(fd.get("status") ?? ""), p_note: String(fd.get("note") ?? "") });
  if (error) go("/admin/inquiries", { error: clean(error.message) });
  go("/admin/inquiries", { notice: "Request updated." });
}
