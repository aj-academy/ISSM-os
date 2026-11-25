"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, ChevronLeft, ChevronRight, RefreshCw, Settings } from "lucide-react";
import { useAdmissionsNotifications } from "@/components/notifications/admissions-notification-provider";
import { Button } from "@/components/ui/button";
import { formatNotificationTimeIst } from "@/lib/notifications/v1-config";
import type { NotificationItemV1, NotificationPriorityV1 } from "@/types/notifications";
import { cn } from "@/lib/utils";

function priorityChip(priority: NotificationPriorityV1) {
  switch (priority) {
    case "URGENT":
      return "border-[var(--issm-danger)]/30 bg-[var(--issm-danger-soft)] text-[var(--issm-danger)]";
    case "HIGH":
      return "border-[var(--issm-amber-border)]/40 bg-[var(--issm-warning-soft)] text-[var(--issm-amber)]";
    default:
      return "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-muted)]";
  }
}

export function AdmissionsNotificationsHistory({
  enabled,
  initialNotice,
}: {
  enabled: boolean;
  initialNotice?: string | null;
}) {
  const ctx = useAdmissionsNotifications();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<NotificationItemV1[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const pageSize = 20;

  const loadPage = useCallback(
    async (targetFilter: "all" | "unread", targetPage: number) => {
      if (!enabled) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/notifications?filter=${targetFilter}&page=${targetPage}&limit=${pageSize}`,
          { method: "GET", cache: "no-store", credentials: "same-origin" },
        );
        if (!res.ok) {
          setError("Could not load notification history.");
          return;
        }
        const data = (await res.json()) as {
          items?: NotificationItemV1[];
          unreadCount?: number;
          total?: number;
          hasMore?: boolean;
        };
        setItems(Array.isArray(data.items) ? data.items : []);
        setUnreadCount(typeof data.unreadCount === "number" ? data.unreadCount : 0);
        setTotal(typeof data.total === "number" ? data.total : 0);
        setHasMore(Boolean(data.hasMore));
      } catch {
        setError("Network error while loading notifications.");
      } finally {
        setLoading(false);
      }
    },
    [enabled],
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) void loadPage(filter, page);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filter, page, loadPage]);

  async function onMarkRead(id: string) {
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, readAt: nowIso } : item)),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    await ctx?.markRead(id);
    if (filter === "unread") {
      void loadPage("unread", page);
    }
  }

  async function onMarkAllRead() {
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((item) => (item.readAt ? item : { ...item, readAt: nowIso })));
    setUnreadCount(0);
    await ctx?.markAllRead();
    if (filter === "unread") {
      setPage(1);
      void loadPage("unread", 1);
    }
  }

  if (!enabled) {
    return (
      <div className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-6">
        <h1 className="m-0 text-base font-bold text-[var(--issm-navy)]">Notifications</h1>
        <p className="mt-2 text-sm text-[var(--issm-muted)]">
          Admissions notifications are currently disabled for this environment.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {initialNotice === "access-changed" ? (
        <div
          role="status"
          className="rounded-[var(--issm-radius)] border border-[var(--issm-amber-border)]/40 bg-[var(--issm-warning-soft)] px-4 py-3 text-xs text-[var(--issm-amber)]"
        >
          That record is no longer assigned to you or accessible with your current permissions.
        </div>
      ) : initialNotice === "unavailable" ? (
        <div
          role="status"
          className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3 text-xs text-[var(--issm-muted)]"
        >
          The selected notification or target record is no longer available.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Filter notifications"
            className="inline-flex rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-bg)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filter === "all"}
              onClick={() => {
                setFilter("all");
                setPage(1);
              }}
              className={cn(
                "rounded-[6px] px-3 py-1.5 text-xs font-semibold transition-colors",
                filter === "all"
                  ? "bg-[var(--issm-surface)] text-[var(--issm-navy)] shadow-xs"
                  : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
              )}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "unread"}
              onClick={() => {
                setFilter("unread");
                setPage(1);
              }}
              className={cn(
                "rounded-[6px] px-3 py-1.5 text-xs font-semibold transition-colors",
                filter === "unread"
                  ? "bg-[var(--issm-surface)] text-[var(--issm-navy)] shadow-xs"
                  : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
              )}
            >
              Unread {unreadCount > 0 ? `(${unreadCount})` : ""}
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadPage(filter, page)}
            disabled={loading}
          >
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>

        <div className="flex items-center gap-2">
          {unreadCount > 0 ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void onMarkAllRead()}>
              <CheckCheck className="mr-1.5 h-3.5 w-3.5" />
              Mark all as read
            </Button>
          ) : null}
          <Link
            href="/admissions/settings/notifications"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 text-xs font-semibold text-[var(--issm-navy)] no-underline hover:border-[var(--issm-brand)]"
          >
            <Settings className="h-3.5 w-3.5" aria-hidden />
            Preferences &amp; Push
          </Link>
        </div>
      </div>

      <div className="overflow-hidden rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)]">
        {loading && items.length === 0 ? (
          <div className="space-y-2 p-4">
            <div className="h-14 animate-pulse rounded bg-[var(--issm-adm-skeleton-soft)]" />
            <div className="h-14 animate-pulse rounded bg-[var(--issm-adm-skeleton-soft)]" />
            <div className="h-14 animate-pulse rounded bg-[var(--issm-adm-skeleton-soft)]" />
          </div>
        ) : error ? (
          <div className="p-8 text-center">
            <p className="m-0 text-sm text-[var(--issm-danger)]">{error}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => void loadPage(filter, page)}
            >
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="mx-auto h-7 w-7 text-[var(--issm-muted)]" aria-hidden />
            <p className="mt-2 text-sm font-semibold text-[var(--issm-ink)]">
              {filter === "unread" ? "No unread notifications" : "No notifications yet"}
            </p>
            <p className="mt-1 text-xs text-[var(--issm-muted)]">
              {filter === "unread"
                ? "Switch to All to browse earlier notifications."
                : "Lead assignments, follow-up alerts, and admissions updates will appear here."}
            </p>
          </div>
        ) : (
          <ul className="m-0 list-none divide-y divide-[var(--issm-line)] p-0">
            {items.map((item) => {
              const unread = !item.readAt;
              return (
                <li
                  key={item.id}
                  className={cn(
                    "flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between",
                    unread ? "bg-[var(--issm-brand-soft)]/30" : "",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {unread ? (
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--issm-brand)]"
                          aria-label="Unread"
                        />
                      ) : null}
                      <span className="text-sm font-semibold text-[var(--issm-ink)]">
                        {item.title}
                      </span>
                      <span
                        className={cn(
                          "rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase",
                          priorityChip(item.priority),
                        )}
                      >
                        {item.priority}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--issm-muted)]">{item.bodyText}</p>
                    <p className="mt-1 text-[11px] text-[var(--issm-muted)]">
                      {formatNotificationTimeIst(item.createdAt)} IST
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={`/api/notifications/${encodeURIComponent(item.id)}/open`}
                      className="inline-flex min-h-[34px] items-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 text-xs font-semibold text-[var(--issm-navy)] no-underline hover:border-[var(--issm-brand)]"
                    >
                      Open
                    </a>
                    {unread ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void onMarkRead(item.id)}
                      >
                        Mark as read
                      </Button>
                    ) : (
                      <span className="px-2 text-[11px] text-[var(--issm-muted)]">Read</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {total > pageSize ? (
        <div className="flex items-center justify-between text-xs text-[var(--issm-muted)]">
          <span>
            Page {page} · Showing {items.length} of {total}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="mr-1 h-3.5 w-3.5" />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hasMore || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
