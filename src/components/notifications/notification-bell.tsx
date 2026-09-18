import Link from "next/link";
import { Bell } from "lucide-react";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { notificationsHrefFromRoleLabel } from "@/lib/notifications/cta";
import { countOwnUnreadNotifications } from "@/server/services/notifications/inbox";

export async function NotificationBell({
  roleLabel,
  iconOnly = false,
}: {
  roleLabel: string;
  iconOnly?: boolean;
}) {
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

  if (iconOnly) {
    return (
      <Link
        href={href}
        aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--issm-navy)] hover:bg-[var(--issm-brand-soft)]"
      >
        <Bell className="h-5 w-5" aria-hidden />
        {count > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-[var(--issm-brand)] px-1 text-center text-[10px] font-bold text-white">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </Link>
    );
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
