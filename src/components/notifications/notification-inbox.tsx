"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { safeCtaPath } from "@/lib/notifications/cta";
import { cn } from "@/lib/utils";
import { notifyAcademicsBellChanged } from "@/components/notifications/notification-bell";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/server/actions/notifications";
import type { NotificationItem } from "@/types/notifications";

export function NotificationInbox({ items }: { items: NotificationItem[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [pendingAll, startAllTransition] = useTransition();

  const resolvedItems = useMemo(
    () =>
      items.map((item) => ({
        ...item,
        isRead: Boolean(item.readAt) || readIds.has(item.id),
      })),
    [items, readIds],
  );

  const unreadCount = useMemo(
    () => resolvedItems.filter((item) => !item.isRead).length,
    [resolvedItems],
  );

  const visibleItems = useMemo(
    () => (filter === "unread" ? resolvedItems.filter((item) => !item.isRead) : resolvedItems),
    [filter, resolvedItems],
  );

  async function handleMarkRead(id: string) {
    setError(null);
    setPendingId(id);
    try {
      const fd = new FormData();
      fd.set("id", id);
      await markNotificationReadAction(fd);
      setReadIds((prev) => new Set(prev).add(id));
      notifyAcademicsBellChanged();
      router.refresh();
    } catch {
      setError("Could not mark notification as read. Please try again.");
    } finally {
      setPendingId(null);
    }
  }

  function handleMarkAllRead() {
    setError(null);
    startAllTransition(async () => {
      try {
        await markAllNotificationsReadAction();
        setReadIds(new Set(items.map((i) => i.id)));
        notifyAcademicsBellChanged();
        router.refresh();
      } catch {
        setError("Could not mark all notifications as read. Please try again.");
      }
    });
  }

  return (
    <div className="space-y-4" data-notifications-inbox="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Notification filter">
          <Button
            type="button"
            size="compact"
            variant={filter === "all" ? "default" : "outline"}
            onClick={() => setFilter("all")}
          >
            All ({resolvedItems.length})
          </Button>
          <Button
            type="button"
            size="compact"
            variant={filter === "unread" ? "default" : "outline"}
            onClick={() => setFilter("unread")}
          >
            Unread ({unreadCount})
          </Button>
        </div>

        {unreadCount > 0 ? (
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pendingAll}
            onClick={handleMarkAllRead}
          >
            <CheckCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {pendingAll ? "Marking all read…" : "Mark all read"}
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}

      {visibleItems.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--issm-line)] bg-white px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
          {filter === "unread" ? "No unread notifications." : "No notifications yet."}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {visibleItems.map((item) => {
            const href = safeCtaPath(item.ctaPath);
            const busy = pendingId === item.id || pendingAll;
            return (
              <li
                key={item.id}
                data-notification-read={item.isRead ? "true" : "false"}
                onClick={() => {
                  if (!item.isRead && !busy) {
                    void handleMarkRead(item.id);
                  }
                }}
                className={cn(
                  "rounded-lg border bg-white p-4 transition-colors",
                  item.isRead
                    ? "border-[var(--issm-line)]"
                    : "cursor-pointer border-l-4 border-[var(--issm-line)] border-l-[var(--issm-brand)] bg-[#fdfcff]",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="m-0 text-[14px] font-semibold text-[var(--issm-ink)]">
                        {item.title}
                      </p>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium",
                          item.isRead
                            ? "bg-slate-100 text-slate-600"
                            : "bg-rose-50 text-[var(--issm-brand)]",
                        )}
                      >
                        {item.isRead ? "Read" : "Unread"}
                      </span>
                    </div>
                    <p className="m-0 text-[13px] text-[var(--issm-muted)]">{item.bodyText}</p>
                  </div>
                  <time
                    dateTime={item.createdAt}
                    className="shrink-0 text-[12px] text-[var(--issm-muted)]"
                  >
                    {formatDisplayDateTime(item.createdAt)}
                  </time>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {href ? (
                    <Link
                      href={href}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (!item.isRead && !busy) {
                          void handleMarkRead(item.id);
                        }
                      }}
                      className="text-[13px] font-medium text-primary hover:underline"
                    >
                      Open
                    </Link>
                  ) : null}
                  {!item.isRead ? (
                    <Button
                      type="button"
                      size="compact"
                      variant="ghost"
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleMarkRead(item.id);
                      }}
                    >
                      {pendingId === item.id ? "Marking…" : "Mark read"}
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
