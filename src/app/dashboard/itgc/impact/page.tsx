import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getPhase2Context } from "@/lib/phase2/context";
import { can } from "@/lib/phase2/permissions";
import { loadMembers, memberName } from "@/lib/phase2/ccm-queries";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { ErrorState } from "@/components/dashboard/ErrorState";
import { Banner, PageHeader, PermissionDenied, StatusBadge, cardClass, fmtDate, fmtDateTime, inputClass, label, labelClass, primaryBtn, secondaryBtn } from "@/components/phase2/ui";
import { assessImpactAction, assignImpactAction, decideImpactAction, reopenImpactAction } from "@/lib/actions/itgc-impact";

type SP = { status?: string; notice?: string; error?: string };
type Row = {
  id: string; itgc_exception_id: string; affected_kind: string; label: string; status: string; proposed_conclusion: string | null;
  assessment_text: string | null; content_hash: string | null; assigned_to: string | null; due_date: string | null;
  assessed_by: string | null; assessed_at: string | null; decided_by: string | null; decided_at: string | null; decision_note: string | null;
  last_reopen_reason: string | null; itgc_exceptions: { description: string | null } | { description: string | null }[] | null;
};
const CONCLUSIONS: [string, string][] = [
  ["no_impact", "No impact on reliance"],
  ["rely_with_additional_procedures", "Rely, with additional procedures"],
  ["cannot_rely", "Cannot rely"],
  ["unable_to_conclude", "Unable to conclude"],
];
const STATUSES = ["pending", "assessed", "returned", "approved"];
const conclusionLabel = (v: string | null) => CONCLUSIONS.find((c) => c[0] === v)?.[1] ?? "Not yet assessed";

export default async function ImpactPage({ searchParams }: { searchParams: SP }) {
  let p2;
  try { p2 = await getPhase2Context(); } catch (e) { return <ErrorState message={(e as Error).message} />; }
  const header = <PageHeader eyebrow="ITGC & automated-control assurance" title="Dependency impact assessments" subtitle={p2?.ctx.org.name} />;
  if (!p2) return <EmptyState title="No organization yet" description="Join or create an organization first." />;
  const { ctx } = p2;
  const internal = can(ctx.role, "itgc.view_internal");
  if (!internal && !can(ctx.role, "itgc.view_approved")) return <>{header}<PermissionDenied /></>;

  const supabase = await createClient();
  const status = STATUSES.includes(searchParams.status ?? "") ? searchParams.status! : "";
  let query = supabase.from("itgc_impact_assessments")
    .select("id, itgc_exception_id, affected_kind, label, status, proposed_conclusion, assessment_text, content_hash, assigned_to, due_date, assessed_by, assessed_at, decided_by, decided_at, decision_note, last_reopen_reason, itgc_exceptions(description)")
    .eq("organization_id", ctx.org.id).order("due_date", { ascending: true, nullsFirst: false });
  if (status) query = query.eq("status", status);
  const [{ data, error }, members, { data: canReviewData }, { data: settingRow }] = await Promise.all([
    query,
    internal ? loadMembers(supabase, ctx.org.id).catch(() => []) : Promise.resolve([]),
    internal ? supabase.rpc("p2_can_review", { p_org: ctx.org.id }) : Promise.resolve({ data: false }),
    internal ? supabase.from("engagement_review_settings").select("require_separate_review").eq("organization_id", ctx.org.id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (error) return <>{header}<ErrorState message={error.message} /></>;
  const rows = (data ?? []) as unknown as Row[];
  const canReview = canReviewData === true;
  const requireSeparate = settingRow?.require_separate_review ?? true;
  const canPrepare = can(ctx.role, "itgc.exception.start");
  const internalMembers = members.filter((m: { role?: string }) => !["external_auditor", "viewer"].includes(m.role ?? ""));
  const today = new Date().toISOString().slice(0, 10);
  const who = (id: string | null) => (id ? (id === ctx.userId ? "You" : memberName(members, id)) : "Unassigned");
  const exDesc = (r: Row) => { const e = Array.isArray(r.itgc_exceptions) ? r.itgc_exceptions[0] : r.itgc_exceptions; return e?.description ?? ""; };
  const back = `/dashboard/itgc/impact${status ? `?status=${status}` : ""}`;

  return (
    <>
      {header}
      <Banner notice={searchParams.notice} error={searchParams.error} />
      <p className="mb-4 rounded-md border border-line bg-panel px-4 py-3 text-sm text-mute">
        When an ITGC or automated-control exception is raised, each control that may depend on it is flagged here for assessment.
        A flag is not a finding: nothing is treated as failed, and a reliance conclusion exists only once a reviewer with explicit
        approval authority approves the exact assessment.
      </p>
      <form method="get" className="mb-4 flex items-end gap-2">
        <div>
          <label htmlFor="st" className={labelClass}>Status</label>
          <select id="st" name="status" defaultValue={status} className={inputClass}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
        <button className={secondaryBtn} type="submit">Filter</button>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={internal ? "No impact assessments" : "No approved impact assessments"} description={internal ? "They are created automatically when an ITGC or automated-control exception is raised." : "Approved assessments appear here once a reviewer approves them."} />
      ) : (
        <div className="space-y-4">
          {rows.map((r) => {
            const overdue = r.status !== "approved" && r.due_date !== null && r.due_date < today;
            const isAssessor = r.assessed_by === ctx.userId;
            return (
              <article key={r.id} className={cardClass} aria-label={r.label}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-paper">{r.label}</h2>
                    {internal && exDesc(r) && <p className="mt-0.5 text-xs text-mute">Raised from exception: {exDesc(r)}</p>}
                  </div>
                  <div className="flex items-center gap-2"><StatusBadge value={r.status} />{overdue && <span className="text-xs text-red-400">Overdue</span>}</div>
                </div>
                <dl className="mt-3 grid grid-cols-1 gap-2 text-xs md:grid-cols-3">
                  <div><dt className="text-mute">Proposed conclusion</dt><dd className="text-paper">{conclusionLabel(r.proposed_conclusion)}{r.status !== "approved" && r.proposed_conclusion ? " (not yet approved)" : ""}</dd></div>
                  {internal && <div><dt className="text-mute">Assigned to</dt><dd className="text-paper">{who(r.assigned_to)}</dd></div>}
                  <div><dt className="text-mute">Due</dt><dd className="text-paper">{r.due_date ? fmtDate(r.due_date) : "—"}</dd></div>
                </dl>
                {r.assessment_text && <p className="mt-3 whitespace-pre-wrap text-sm text-paper">{r.assessment_text}</p>}
                {r.decision_note && <p className="mt-2 text-xs text-mute">Reviewer note: {r.decision_note}{r.decided_at ? ` (${fmtDateTime(r.decided_at)})` : ""}</p>}
                {internal && r.last_reopen_reason && r.status !== "approved" && <p className="mt-2 text-xs text-amber-300">Reopened: {r.last_reopen_reason}</p>}

                {internal && r.status !== "approved" && canPrepare && (
                  <details className="mt-4 print:hidden">
                    <summary className="cursor-pointer text-sm text-signal">{r.status === "assessed" ? "Revise the assessment" : "Record assessment"} / assign</summary>
                    <div className="mt-3 grid gap-4 md:grid-cols-2">
                      <form action={assessImpactAction} className="space-y-2">
                        <input type="hidden" name="id" value={r.id} /><input type="hidden" name="return_to" value={back} />
                        <label htmlFor={`c-${r.id}`} className={labelClass}>Reliance conclusion (proposed)</label>
                        <select id={`c-${r.id}`} name="conclusion" required defaultValue={r.proposed_conclusion ?? ""} className={inputClass}>
                          <option value="" disabled>Choose…</option>
                          {CONCLUSIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                        <label htmlFor={`a-${r.id}`} className={labelClass}>Reasoning (at least 20 characters)</label>
                        <textarea id={`a-${r.id}`} name="assessment" rows={4} required minLength={20} defaultValue={r.assessment_text ?? ""} className={inputClass} />
                        <button className={primaryBtn} type="submit">Save and send for review</button>
                      </form>
                      <form action={assignImpactAction} className="space-y-2">
                        <input type="hidden" name="id" value={r.id} /><input type="hidden" name="return_to" value={back} />
                        <label htmlFor={`u-${r.id}`} className={labelClass}>Assign to</label>
                        <select id={`u-${r.id}`} name="assignee" defaultValue={r.assigned_to ?? ""} className={inputClass}>
                          <option value="">Unassigned</option>
                          {internalMembers.map((m: { user_id: string }) => <option key={m.user_id} value={m.user_id}>{memberName(members, m.user_id)}</option>)}
                        </select>
                        <label htmlFor={`d-${r.id}`} className={labelClass}>Due date</label>
                        <input id={`d-${r.id}`} type="date" name="due_date" defaultValue={r.due_date ?? ""} className={inputClass} />
                        <button className={secondaryBtn} type="submit">Save assignment</button>
                      </form>
                    </div>
                  </details>
                )}

                {internal && r.status === "assessed" && (
                  canReview && !(requireSeparate && isAssessor) ? (
                    <form action={decideImpactAction} className="mt-4 space-y-2 border-t border-line pt-4 print:hidden">
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="expected_hash" value={r.content_hash ?? ""} /><input type="hidden" name="return_to" value={back} />
                      <p className="text-xs text-mute">Your decision applies to exactly the conclusion and reasoning shown above.</p>
                      <label htmlFor={`n-${r.id}`} className={labelClass}>Decision rationale (at least 10 characters)</label>
                      <textarea id={`n-${r.id}`} name="note" rows={2} required minLength={10} className={inputClass} />
                      <div className="flex gap-2">
                        <button name="decision" value="approved" className={primaryBtn} type="submit">Approve conclusion</button>
                        <button name="decision" value="returned" className={secondaryBtn} type="submit">Return</button>
                      </div>
                    </form>
                  ) : (
                    <p className="mt-4 border-t border-line pt-3 text-xs text-mute">
                      {!canReview ? "Awaiting a reviewer who has been explicitly assigned review-approval authority." : "This engagement requires a separate reviewer: the preparer cannot decide their own assessment."}
                    </p>
                  )
                )}

                {internal && r.status === "approved" && (canReview || ctx.role === "owner" || ctx.role === "admin") && (
                  <form action={reopenImpactAction} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4 print:hidden">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="return_to" value={back} />
                    <div className="min-w-[16rem] flex-1"><label htmlFor={`r-${r.id}`} className={labelClass}>Reopen (rationale required)</label><input id={`r-${r.id}`} name="reason" required minLength={10} className={inputClass} /></div>
                    <button className={secondaryBtn} type="submit">Reopen for re-assessment</button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
      <p className="mt-6 text-xs text-mute"><Link href="/dashboard/itgc/exceptions" className="text-signal hover:underline">Exception review →</Link></p>
    </>
  );
}
