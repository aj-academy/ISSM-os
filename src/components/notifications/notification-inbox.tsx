import Link from "next/link";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/server/actions/notifications";
import { Button } from "@/components/ui/button";
import { safeCtaPath } from "@/lib/notifications/cta";
import type { NotificationItem } from "@/types/notifications";

export function NotificationInbox({ items }: { items: NotificationItem[] }) {
  return (
    <div className="space-y-4">
      {items.some((item) => !item.readAt) ? (
        <form data-issm-confirm="save" action={markAllNotificationsReadAction}>
          <Button type="submit" size="sm" variant="outline">
            Mark all read
          </Button>
        </form>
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
                    <form data-issm-confirm="save" action={markNotificationReadAction}>
                      <input type="hidden" name="id" value={item.id} />
                      <Button type="submit" size="sm" variant="ghost">
                        Mark read
                      </Button>
                    </form>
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
