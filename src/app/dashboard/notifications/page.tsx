import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getOrgContext } from "@/lib/supabase/org";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { ErrorState } from "@/components/dashboard/ErrorState";
import { PageHeader, cardClass, fmtDateTime, primaryBtn, secondaryBtn } from "@/components/phase2/ui";
import { markNotificationsReadAction } from "@/lib/actions/notifications";

type N = { id: string; kind: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null };

export default async function NotificationsPage() {
  const ctx = await getOrgContext();
  if (!ctx?.org) return <EmptyState title="No organization yet" description="Join or create an organization first." />;
  const supabase = await createClient();
  // RLS returns only this user's own notifications for clients they still belong to.
  const { data, error } = await supabase.from("notifications").select("id, kind, title, body, link, created_at, read_at")
    .eq("organization_id", ctx.org.id).order("created_at", { ascending: false }).limit(100);
  const header = <PageHeader eyebrow="Inbox" title="Notifications" subtitle={ctx.org.name} />;
  if (error) return <>{header}<ErrorState message={error.message} /></>;
  const rows = (data ?? []) as N[];
  const unread = rows.filter((r) => !r.read_at).length;
  return (
    <div className="mx-auto max-w-3xl p-8">
      {header}
      <p className="mb-4 rounded-md border border-line bg-panel px-4 py-3 text-xs text-mute">
        In-app notifications only. No email provider is connected, and due-date reminders are not sent automatically: overdue work is
        shown on My Work. Notifications name the item, never its contents.
      </p>
      {unread > 0 && (
        <form action={markNotificationsReadAction} className="mb-4">
          <button className={secondaryBtn} type="submit">Mark all {unread} as read</button>
        </form>
      )}
      {rows.length === 0 ? (
        <EmptyState title="Nothing yet" description="You will be notified here when work is assigned to you, when something needs your review, or when a decision is made on your submission." />
      ) : (
        <ul className="space-y-2">
          {rows.map((n) => (
            <li key={n.id} className={`${cardClass} flex items-start justify-between gap-3 ${n.read_at ? "opacity-70" : "border-signal/40"}`}>
              <div>
                <p className="text-sm font-semibold text-paper">{!n.read_at && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-signal align-middle" aria-label="Unread" />}{n.title}</p>
                {n.body && <p className="mt-0.5 text-sm text-mute">{n.body}</p>}
                <p className="mt-1 text-[11px] text-mute">{fmtDateTime(n.created_at)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {n.link && <Link href={n.link} className="text-xs text-signal hover:underline">Open</Link>}
                {!n.read_at && (
                  <form action={markNotificationsReadAction}><input type="hidden" name="id" value={n.id} /><button className={primaryBtn} type="submit">Mark read</button></form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
