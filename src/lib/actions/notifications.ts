"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Mark the signed-in user's own notifications as read (the database only ever touches their own rows). */
export async function markNotificationsReadAction(fd: FormData) {
  const supabase = await createClient();
  const id = String(fd.get("id") ?? "").trim();
  await supabase.rpc("p2_notifications_mark_read", { p_ids: id ? [id] : null });
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/notifications");
}
