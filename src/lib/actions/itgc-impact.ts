"use server";

import { createClient } from "@/lib/supabase/server";
import { done, fail, friendly, gate, txt } from "@/lib/phase2/action-utils";

/**
 * ITGC dependency impact-assessment actions. The database functions (p2_itgc_impact_*) enforce roles,
 * explicit review authority, separate reviewer, version binding and the reopen rationale. Nothing here
 * concludes anything: a preparer proposes a reliance conclusion and a reviewer approves that exact version.
 */
const BASE = "/dashboard/itgc/impact";

export async function assignImpactAction(fd: FormData) {
  const { returnTo } = await gate(fd, "itgc.exception.start", BASE);
  const id = txt(fd, "id");
  if (!id) fail(returnTo, "Missing assessment.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("p2_itgc_impact_assign", { p_id: id, p_user: txt(fd, "assignee") ?? null, p_due: txt(fd, "due_date") ?? null });
  if (error) fail(returnTo, friendly(error.message));
  done(returnTo, "Assignment saved.");
}

export async function assessImpactAction(fd: FormData) {
  const { returnTo } = await gate(fd, "itgc.exception.start", BASE);
  const id = txt(fd, "id");
  if (!id) fail(returnTo, "Missing assessment.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("p2_itgc_impact_assess", { p_id: id, p_conclusion: txt(fd, "conclusion") ?? "", p_text: txt(fd, "assessment") ?? "" });
  if (error) fail(returnTo, friendly(error.message));
  done(returnTo, "Assessment recorded and sent for review. It is not a reliance decision until a reviewer approves it.");
}

export async function decideImpactAction(fd: FormData) {
  const { returnTo } = await gate(fd, "itgc.view_internal", BASE);
  const id = txt(fd, "id");
  const decision = txt(fd, "decision");
  const hash = txt(fd, "expected_hash");
  if (!id || !decision || !hash) fail(returnTo, "Missing assessment, decision or version.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("p2_itgc_impact_decide", { p_id: id, p_decision: decision, p_note: txt(fd, "note") ?? "", p_expected_hash: hash });
  if (error) fail(returnTo, friendly(error.message));
  done(returnTo, decision === "approved" ? "Reliance conclusion approved." : "Returned to the preparer.");
}

export async function reopenImpactAction(fd: FormData) {
  const { returnTo } = await gate(fd, "itgc.view_internal", BASE);
  const id = txt(fd, "id");
  if (!id) fail(returnTo, "Missing assessment.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("p2_itgc_impact_reopen", { p_id: id, p_reason: txt(fd, "reason") ?? "" });
  if (error) fail(returnTo, friendly(error.message));
  done(returnTo, "Assessment reopened; it needs a fresh assessment and review.");
}
