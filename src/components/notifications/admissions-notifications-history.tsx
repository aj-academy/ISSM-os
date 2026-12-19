"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Calendar,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Filter,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { useAdmissionsNotifications } from "@/components/notifications/admissions-notification-provider";
import { Button } from "@/components/ui/button";
import { IssmLoader, IssmSpinner } from "@/components/ux/issm-loader";
import {
  NOTIFICATION_DATE_PRESETS,
  NOTIFICATION_DATE_PRESET_LABELS,
} from "@/lib/notifications/notification-filters";
import { formatNotificationTimeIst } from "@/lib/notifications/v1-config";
import type {
  NotificationDatePreset,
  NotificationItemV1,
  NotificationPriorityV1,
  NotificationSourceOption,
} from "@/types/notifications";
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
  sourceOptions = [],
}: {
  enabled: boolean;
  initialNotice?: string | null;
  sourceOptions?: NotificationSourceOption[];
}) {
  const ctx = useAdmissionsNotifications();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [datePreset, setDatePreset] = useState<NotificationDatePreset>("ALL");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [source, setSource] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<NotificationItemV1[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const pageSize = 20;
  const hasActiveFilters =
    filter !== "all" || datePreset !== "ALL" || source !== "ALL";
  const customRangeIncomplete =
    datePreset === "CUSTOM" && (!customFrom || !customTo);
  const customRangeInvalid =
    datePreset === "CUSTOM" &&
    Boolean(customFrom) &&
    Boolean(customTo) &&
    customFrom > customTo;

  const loadPage = useCallback(
    async (params: {
      targetFilter: "all" | "unread";
      targetPage: number;
      targetDatePreset: NotificationDatePreset;
      targetFrom: string;
      targetTo: string;
      targetSource: string;
    }) => {
      if (!enabled) return;
      if (
        params.targetDatePreset === "CUSTOM" &&
        (!params.targetFrom || !params.targetTo || params.targetFrom > params.targetTo)
      ) {
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          filter: params.targetFilter,
          page: String(params.targetPage),
          limit: String(pageSize),
        });
        if (params.targetDatePreset !== "ALL") {
          qs.set("datePreset", params.targetDatePreset);
          if (params.targetDatePreset === "CUSTOM") {
            qs.set("from", params.targetFrom);
            qs.set("to", params.targetTo);
          }
        }
        if (params.targetSource && params.targetSource !== "ALL") {
          qs.set("source", params.targetSource);
        }

        const res = await fetch(`/api/notifications?${qs.toString()}`, {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
        });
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
      if (!cancelled) {
        void loadPage({
          targetFilter: filter,
          targetPage: page,
          targetDatePreset: datePreset,
          targetFrom: customFrom,
          targetTo: customTo,
          targetSource: source,
        });
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filter, page, datePreset, customFrom, customTo, source, loadPage]);

  function reloadCurrent() {
    void loadPage({
      targetFilter: filter,
      targetPage: page,
      targetDatePreset: datePreset,
      targetFrom: customFrom,
      targetTo: customTo,
      targetSource: source,
    });
  }

  function handleClearFilters() {
    setFilter("all");
    setDatePreset("ALL");
    setCustomFrom("");
    setCustomTo("");
    setSource("ALL");
    setPage(1);
  }

  async function onMarkRead(id: string) {
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, readAt: nowIso } : item)),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    await ctx?.markRead(id);
    if (filter === "unread") {
      void loadPage({
        targetFilter: "unread",
        targetPage: page,
        targetDatePreset: datePreset,
        targetFrom: customFrom,
        targetTo: customTo,
        targetSource: source,
      });
    }
  }

  async function onMarkAllRead() {
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((item) => (item.readAt ? item : { ...item, readAt: nowIso })));
    setUnreadCount(0);
    await ctx?.markAllRead();
    if (filter === "unread") {
      setPage(1);
      void loadPage({
        targetFilter: "unread",
        targetPage: 1,
        targetDatePreset: datePreset,
        targetFrom: customFrom,
        targetTo: customTo,
        targetSource: source,
      });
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

  const startIndex = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = total === 0 ? 0 : Math.min((page - 1) * pageSize + items.length, total);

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

      <div className="space-y-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Filter notifications by read status"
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
              onClick={reloadCurrent}
              disabled={loading || customRangeIncomplete || customRangeInvalid}
            >
              {loading ? (
                <IssmSpinner className="mr-1.5 text-current" />
              ) : (
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              )}
              Refresh
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

        <div className="flex flex-col gap-2.5 border-t border-[var(--issm-line)] pt-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="flex flex-col gap-1 sm:min-w-[180px]">
            <label
              htmlFor="notifications-date-filter"
              className="flex items-center gap-1 text-[11px] font-semibold text-[var(--issm-muted)]"
            >
              <Calendar className="h-3 w-3" aria-hidden />
              Date
            </label>
            <select
              id="notifications-date-filter"
              value={datePreset}
              onChange={(event) => {
                const next = event.target.value as NotificationDatePreset;
                setDatePreset(next);
                if (next !== "CUSTOM") {
                  setCustomFrom("");
                  setCustomTo("");
                }
                setPage(1);
              }}
              className="h-9 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2.5 text-xs font-medium text-[var(--issm-ink)] focus:border-[var(--issm-brand)] focus:outline-none"
            >
              {NOTIFICATION_DATE_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {NOTIFICATION_DATE_PRESET_LABELS[preset]}
                </option>
              ))}
            </select>
          </div>

          {datePreset === "CUSTOM" ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="notifications-date-from"
                  className="text-[11px] font-semibold text-[var(--issm-muted)]"
                >
                  From
                </label>
                <input
                  id="notifications-date-from"
                  type="date"
                  value={customFrom}
                  onChange={(event) => {
                    setCustomFrom(event.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2.5 text-xs text-[var(--issm-ink)] focus:border-[var(--issm-brand)] focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="notifications-date-to"
                  className="text-[11px] font-semibold text-[var(--issm-muted)]"
                >
                  To
                </label>
                <input
                  id="notifications-date-to"
                  type="date"
                  value={customTo}
                  onChange={(event) => {
                    setCustomTo(event.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2.5 text-xs text-[var(--issm-ink)] focus:border-[var(--issm-brand)] focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-1 sm:min-w-[200px]">
            <label
              htmlFor="notifications-source-filter"
              className="flex items-center gap-1 text-[11px] font-semibold text-[var(--issm-muted)]"
            >
              <Filter className="h-3 w-3" aria-hidden />
              Lead Source
            </label>
            <select
              id="notifications-source-filter"
              value={source}
              onChange={(event) => {
                setSource(event.target.value);
                setPage(1);
              }}
              className="h-9 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2.5 text-xs font-medium text-[var(--issm-ink)] focus:border-[var(--issm-brand)] focus:outline-none"
            >
              <option value="ALL">All Sources</option>
              {sourceOptions.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>

          {hasActiveFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearFilters}
              className="h-9 text-xs text-[var(--issm-muted)] hover:text-[var(--issm-ink)]"
            >
              <X className="mr-1 h-3.5 w-3.5" />
              Clear Filters
            </Button>
          ) : null}

          <div className="text-xs text-[var(--issm-muted)] sm:ml-auto sm:pb-1.5">
            {customRangeInvalid ? (
              <span className="text-[var(--issm-danger)]">
                End date must be on or after start date.
              </span>
            ) : customRangeIncomplete ? (
              <span>Select both start and end dates.</span>
            ) : (
              <span>
                {total === 0
                  ? "0 notifications"
                  : `Showing ${startIndex}–${endIndex} of ${total} notification${total === 1 ? "" : "s"}`}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)]">
        {loading && items.length === 0 ? (
          <IssmLoader variant="section" label="Loading notifications…" className="m-4 min-h-[12rem]" />
        ) : error ? (
          <div className="p-8 text-center">
            <p className="m-0 text-sm text-[var(--issm-danger)]">{error}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={reloadCurrent}
            >
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="mx-auto h-7 w-7 text-[var(--issm-muted)]" aria-hidden />
            <p className="mt-2 text-sm font-semibold text-[var(--issm-ink)]">
              {hasActiveFilters
                ? "No notifications match the selected filters"
                : "No notifications yet"}
            </p>
            <p className="mt-1 text-xs text-[var(--issm-muted)]">
              {hasActiveFilters
                ? "Try broadening the date range, switching lead source, or clearing filters."
                : "Lead assignments, follow-up alerts, and admissions updates will appear here."}
            </p>
            {hasActiveFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={handleClearFilters}
              >
                Clear Filters
              </Button>
            ) : null}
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
                      {item.leadSourceLabel ? (
                        <span className="rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--issm-navy)]">
                          {item.leadSourceLabel}
                        </span>
                      ) : null}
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
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--issm-muted)]">
          <span>
            Page {page} · Showing {startIndex}–{endIndex} of {total}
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
