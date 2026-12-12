"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Public contact / demo request. The request is STORED in the database and the sender is shown the reference. No email is
 * sent (no mail provider is configured), and the confirmation says so. Abuse controls: a hidden honeypot field, a minimum fill
 * time, and per-address and per-email limits enforced in the database function. Raw IP addresses are never stored: only a salted hash.
 */
const MESSAGES: Record<string, string> = {
  invalid_name: "Please enter your name.",
  invalid_email: "Please enter a valid email address.",
  invalid_message: "Please write a message of at least 10 characters (4,000 maximum).",
  invalid_company: "The company name is too long.",
  invalid_request: "That request type is not valid.",
  rate_limited: "Too many requests from this address or email recently. Please try again later.",
};

export async function submitContactAction(fd: FormData) {
  const kind = String(fd.get("kind") ?? "contact") === "demo" ? "demo" : "contact";
  const back = (q: Record<string, string>) => redirect(`/contact?${new URLSearchParams({ kind, ...q }).toString()}`);
  const started = Number(fd.get("started") ?? 0);
  const elapsed = started > 0 ? Math.max(0, Date.now() - started) : 0;
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const ipHash = createHash("sha256").update(`${process.env.CONTACT_HASH_PEPPER ?? "benve-contact"}|${ip}`).digest("hex").slice(0, 40);
  const plan = String(fd.get("plan") ?? "").slice(0, 40);
  const message = String(fd.get("message") ?? "") + (plan ? `\n\n[Plan of interest: ${plan}]` : "");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("p3_submit_contact", {
    p_kind: kind, p_name: String(fd.get("name") ?? ""), p_email: String(fd.get("email") ?? ""), p_company: String(fd.get("company") ?? ""),
    p_message: message, p_ip_hash: ipHash, p_website: String(fd.get("website") ?? ""), p_elapsed_ms: Math.min(elapsed, 86_400_000),
  });
  if (error) {
    const code = Object.keys(MESSAGES).find((c) => error.message.includes(c));
    back({ error: code ? MESSAGES[code] : "We could not record your request. Please try again, or email us directly." });
  }
  const result = data as { reference?: string; recorded?: boolean } | null;
  back({ sent: result?.reference ?? "recorded" });
}
