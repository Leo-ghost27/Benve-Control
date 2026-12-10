import Link from "next/link";
import { cardClass } from "@/components/phase2/ui";

export default function NotificationSettings() {
  return (
    <div className="space-y-4">
      <div className={cardClass}>
        <h2 className="text-sm font-semibold text-paper">In-app notifications: active</h2>
        <p className="mt-2 text-sm text-mute">
          You are notified inside the app when work is assigned to you, when something needs your review, when a decision is made on your
          submission, and when a report is shared with you. See your <Link href="/dashboard/notifications" className="text-signal hover:underline">notification inbox</Link>.
          Notifications name the item and never include its contents.
        </p>
      </div>
      <div className={`${cardClass} border-amber-900/50`}>
        <h2 className="text-sm font-semibold text-amber-300">Not configured: email and reminders</h2>
        <p className="mt-2 text-sm text-mute">
          No email or messaging provider is connected, so nothing is sent outside the app and no per-user preferences are stored. Due-date
          reminders are not sent automatically; overdue work appears on My Work. Invitations are delivered as single-use links the inviter
          copies and sends themselves.
        </p>
      </div>
    </div>
  );
}
