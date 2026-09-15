import Link from "next/link";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { notificationsHrefFromRoleLabel } from "@/lib/notifications/cta";
import { countOwnUnreadNotifications } from "@/server/services/notifications/inbox";

export async function NotificationBell({ roleLabel }: { roleLabel: string }) {
  const href = notificationsHrefFromRoleLabel(roleLabel);
  if (!href) return null;
  let count = 0;
  if (isPublicSupabaseConfigured()) {
    try {
      count = await countOwnUnreadNotifications();
    } catch {
      count = 0;
    }
  }
  return (
    <Link href={href} className="relative text-sm text-muted-foreground hover:text-foreground">
      Notifications
      {count > 0 ? (
        <span className="ml-1 rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground">
          {count}
        </span>
      ) : null}
    </Link>
  );
}
