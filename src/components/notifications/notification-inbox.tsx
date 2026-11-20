import Link from "next/link";
import { ToastedServerActionForm } from "@/components/feedback/toasted-server-action-form";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/server/actions/notifications";
import { Button } from "@/components/ui/button";
import { safeCtaPath } from "@/lib/notifications/cta";
import type { NotificationItem } from "@/types/notifications";

export function NotificationInbox({ items }: { items: NotificationItem[] }) {
  return (
    <div className="space-y-4">
      {items.some((item) => !item.readAt) ? (
        <ToastedServerActionForm action={markAllNotificationsReadAction} success="All notifications marked as read.">
          <Button type="submit" size="sm" variant="outline">
            Mark all read
          </Button>
        </ToastedServerActionForm>
      ) : null}
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notifications yet.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const href = safeCtaPath(item.ctaPath);
            return (
              <li key={item.id} className="rounded-xl border border-border bg-card p-4">
                <p className="text-sm font-medium">{item.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{item.bodyText}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {href ? (
                    <Link href={href} className="text-sm text-primary hover:underline">
                      Open
                    </Link>
                  ) : null}
                  {!item.readAt ? (
                    <ToastedServerActionForm action={markNotificationReadAction} success="Marked as read.">
                      <input type="hidden" name="id" value={item.id} />
                      <Button type="submit" size="sm" variant="ghost">
                        Mark read
                      </Button>
                    </ToastedServerActionForm>
                  ) : (
                    <span className="text-xs text-muted-foreground">Read</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
