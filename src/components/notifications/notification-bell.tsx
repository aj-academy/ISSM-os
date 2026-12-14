"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { notificationsHrefFromRoleLabel } from "@/lib/notifications/cta";

/**
 * Client bell — count loads after paint so notifications never block shell /
 * Academic Setup / Students navigation (was an async RSC await on every render).
 */
export function NotificationBell({
  roleLabel,
  iconOnly = false,
}: {
  roleLabel: string;
  iconOnly?: boolean;
}) {
  const href = notificationsHrefFromRoleLabel(roleLabel);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!href) return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch("/api/notifications?limit=1&page=1", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { unreadCount?: number; enabled?: boolean };
          if (cancelled || data.enabled === false) return;
          setCount(typeof data.unreadCount === "number" ? data.unreadCount : 0);
        })
        .catch(() => {
          /* transient — keep zero */
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [href]);

  if (!href) return null;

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
