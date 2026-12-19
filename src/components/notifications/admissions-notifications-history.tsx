"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useAdmissionsNotifications } from "@/components/notifications/admissions-notification-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IssmLoader, IssmSpinner } from "@/components/ux/issm-loader";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  ADMISSIONS_NOTIFICATION_AUDIENCES,
  ADMISSIONS_NOTIFICATION_AUDIENCE_LABELS,
  ADMISSIONS_NOTIFICATION_PRIORITIES,
  ADMISSIONS_NOTIFICATION_PRIORITY_LABELS,
  ADMISSIONS_NOTIFICATION_QUICK_LINKS,
  type AdmissionsNotificationAudience,
  type AdmissionsNotificationPriority,
  type AdmissionsNotificationRecipientOption,
  type SentAdmissionsNotificationItem,
} from "@/lib/admissions/admissions-notifications";
import { formatNotificationTimeIst } from "@/lib/notifications/v1-config";
import type { NotificationItemV1, NotificationPriorityV1 } from "@/types/notifications";
import { cn } from "@/lib/utils";

function priorityChip(priority: NotificationPriorityV1 | AdmissionsNotificationPriority) {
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
  canCreate = false,
  initialRecipients = [],
  initialSent = [],
}: {
  enabled: boolean;
  initialNotice?: string | null;
  canCreate?: boolean;
  initialRecipients?: AdmissionsNotificationRecipientOption[];
  initialSent?: SentAdmissionsNotificationItem[];
}) {
  const ctx = useAdmissionsNotifications();
  const [section, setSection] = useState<"inbox" | "sent">("inbox");
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<NotificationItemV1[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  // Composer & Sent Notifications state (Admins & Managers)
  const [composerOpen, setComposerOpen] = useState(false);
  const [recipients, setRecipients] =
    useState<AdmissionsNotificationRecipientOption[]>(initialRecipients);
  const [sentItems, setSentItems] = useState<SentAdmissionsNotificationItem[]>(initialSent);
  const [sentLoading, setSentLoading] = useState(false);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [priority, setPriority] = useState<AdmissionsNotificationPriority>("NORMAL");
  const [audience, setAudience] = useState<AdmissionsNotificationAudience>("ALL_STAFF");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [ctaPath, setCtaPath] = useState("/admissions/notifications");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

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

  const loadSent = useCallback(async () => {
    if (!canCreate) return;
    setSentLoading(true);
    try {
      const res = await fetch("/api/admissions/notifications", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        recipients?: AdmissionsNotificationRecipientOption[];
        sent?: SentAdmissionsNotificationItem[];
      };
      if (Array.isArray(data.recipients)) setRecipients(data.recipients);
      if (Array.isArray(data.sent)) setSentItems(data.sent);
    } finally {
      setSentLoading(false);
    }
  }, [canCreate]);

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

  const filteredRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return recipients;
    return recipients.filter(
      (member) =>
        member.fullName.toLowerCase().includes(q) ||
        member.email.toLowerCase().includes(q) ||
        member.roleCode.toLowerCase().includes(q),
    );
  }, [recipients, recipientSearch]);

  function toggleRecipient(userId: string) {
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }

  async function onCreateNotification(event: React.FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/admissions/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          title,
          message,
          priority,
          audience,
          recipientUserIds: audience === "SELECTED" ? selectedUserIds : [],
          ctaPath,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        recipientCount?: number;
      };
      if (!res.ok) {
        setSubmitError(payload.message || "Could not send notification.");
        return;
      }
      const count = Number(payload.recipientCount ?? 0);
      setSubmitSuccess(
        `Notification sent to ${count} ${count === 1 ? "staff member" : "staff members"}.`,
      );
      setTitle("");
      setMessage("");
      setPriority("NORMAL");
      setAudience("ALL_STAFF");
      setSelectedUserIds([]);
      setRecipientSearch("");
      setCtaPath("/admissions/notifications");
      setComposerOpen(false);
      void loadSent();
      if (enabled) void loadPage(filter, 1);
    } catch {
      setSubmitError("Network error while sending notification.");
    } finally {
      setSubmitting(false);
    }
  }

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

  if (!enabled && !canCreate) {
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

      {submitSuccess ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-[var(--issm-radius)] border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900"
        >
          <span>{submitSuccess}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setSubmitSuccess(null)}
            className="text-emerald-700 hover:text-emerald-950"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          {canCreate ? (
            <div
              role="tablist"
              aria-label="Notification views"
              className="inline-flex rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-bg)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={section === "inbox"}
                onClick={() => setSection("inbox")}
                className={cn(
                  "rounded-[6px] px-3 py-1.5 text-xs font-semibold transition-colors",
                  section === "inbox"
                    ? "bg-[var(--issm-surface)] text-[var(--issm-navy)] shadow-xs"
                    : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
                )}
              >
                Inbox {unreadCount > 0 ? `(${unreadCount})` : ""}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={section === "sent"}
                onClick={() => {
                  setSection("sent");
                  void loadSent();
                }}
                className={cn(
                  "rounded-[6px] px-3 py-1.5 text-xs font-semibold transition-colors",
                  section === "sent"
                    ? "bg-[var(--issm-surface)] text-[var(--issm-navy)] shadow-xs"
                    : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
                )}
              >
                Sent Notifications ({sentItems.length})
              </button>
            </div>
          ) : null}

          {section === "inbox" && enabled ? (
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
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              section === "inbox" ? void loadPage(filter, page) : void loadSent()
            }
            disabled={section === "inbox" ? loading : sentLoading}
          >
            {(section === "inbox" ? loading : sentLoading) ? (
              <IssmSpinner className="mr-1.5 text-current" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            )}
            Refresh
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreate ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setSubmitError(null);
                setComposerOpen((open) => !open);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {composerOpen ? "Close Composer" : "Add Notification"}
            </Button>
          ) : null}
          {section === "inbox" && unreadCount > 0 ? (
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

      {/* Add Notification Composer (Admins & Managers only) */}
      {canCreate && composerOpen ? (
        <form
          onSubmit={onCreateNotification}
          className="space-y-4 rounded-[var(--issm-radius)] border border-[var(--issm-brand)]/35 bg-[var(--issm-surface)] p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="m-0 text-sm font-bold text-[var(--issm-navy)]">
                Add Admissions Notification
              </h2>
              <p className="m-0 mt-0.5 text-xs text-[var(--issm-muted)]">
                Send an in-app notification or announcement directly to your Admissions team.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setComposerOpen(false)}
              aria-label="Close composer"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {submitError ? (
            <div
              role="alert"
              className="rounded-md border border-[var(--issm-danger)]/30 bg-[var(--issm-danger-soft)] px-3 py-2 text-xs text-[var(--issm-danger)]"
            >
              {submitError}
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-2">
            <div className="md:col-span-2">
              <label
                htmlFor="adm-notif-title"
                className="mb-1 block text-xs font-semibold text-[var(--issm-ink)]"
              >
                Title *
              </label>
              <Input
                id="adm-notif-title"
                required
                minLength={3}
                maxLength={120}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Today's MBA Follow-up Priority"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="adm-notif-message"
                className="mb-1 block text-xs font-semibold text-[var(--issm-ink)]"
              >
                Message *
              </label>
              <textarea
                id="adm-notif-message"
                required
                minLength={3}
                maxLength={1500}
                rows={3}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Write the notification details for the Admissions team…"
                className="w-full rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-sm text-[var(--issm-ink)] focus:border-[var(--issm-brand)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="adm-notif-audience"
                className="mb-1 block text-xs font-semibold text-[var(--issm-ink)]"
              >
                Target Audience
              </label>
              <select
                id="adm-notif-audience"
                value={audience}
                onChange={(event) =>
                  setAudience(event.target.value as AdmissionsNotificationAudience)
                }
                className="h-10 w-full rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 text-sm text-[var(--issm-ink)]"
              >
                {ADMISSIONS_NOTIFICATION_AUDIENCES.map((aud) => (
                  <option key={aud} value={aud}>
                    {ADMISSIONS_NOTIFICATION_AUDIENCE_LABELS[aud]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="adm-notif-priority"
                className="mb-1 block text-xs font-semibold text-[var(--issm-ink)]"
              >
                Priority
              </label>
              <select
                id="adm-notif-priority"
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value as AdmissionsNotificationPriority)
                }
                className="h-10 w-full rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 text-sm text-[var(--issm-ink)]"
              >
                {ADMISSIONS_NOTIFICATION_PRIORITIES.map((prio) => (
                  <option key={prio} value={prio}>
                    {ADMISSIONS_NOTIFICATION_PRIORITY_LABELS[prio]}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="adm-notif-link"
                className="mb-1 block text-xs font-semibold text-[var(--issm-ink)]"
              >
                Destination Page (when recipient clicks Open)
              </label>
              <select
                id="adm-notif-link"
                value={ctaPath}
                onChange={(event) => setCtaPath(event.target.value)}
                className="h-10 w-full rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 text-sm text-[var(--issm-ink)]"
              >
                {ADMISSIONS_NOTIFICATION_QUICK_LINKS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {audience === "SELECTED" ? (
              <div className="space-y-2 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="adm-notif-recipient-search"
                    className="text-xs font-semibold text-[var(--issm-ink)]"
                  >
                    Select Staff ({selectedUserIds.length} selected)
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedUserIds(filteredRecipients.map((member) => member.userId))
                      }
                      className="text-xs font-medium text-[var(--issm-navy)] hover:underline"
                    >
                      Select visible
                    </button>
                    {selectedUserIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setSelectedUserIds([])}
                        className="text-xs font-medium text-[var(--issm-muted)] hover:underline"
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                </div>
                <Input
                  id="adm-notif-recipient-search"
                  type="search"
                  value={recipientSearch}
                  onChange={(event) => setRecipientSearch(event.target.value)}
                  placeholder="Search staff by name, email, or role…"
                />
                <div className="max-h-48 overflow-y-auto rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-2">
                  {filteredRecipients.length === 0 ? (
                    <p className="m-0 py-4 text-center text-xs text-[var(--issm-muted)]">
                      No matching Admissions staff found.
                    </p>
                  ) : (
                    <ul className="m-0 space-y-1 p-0">
                      {filteredRecipients.map((member) => {
                        const checked = selectedUserIds.includes(member.userId);
                        return (
                          <li key={member.userId} className="list-none">
                            <label className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-xs hover:bg-[var(--issm-surface)]">
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRecipient(member.userId)}
                                />
                                <span className="font-medium text-[var(--issm-ink)]">
                                  {member.fullName}
                                </span>
                                {member.email ? (
                                  <span className="text-[var(--issm-muted)]">({member.email})</span>
                                ) : null}
                              </span>
                              <span className="rounded border border-[var(--issm-line)] bg-[var(--issm-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--issm-muted)]">
                                {member.roleCode}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setComposerOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={submitting}
              loadingLabel="Sending…"
              disabled={audience === "SELECTED" && selectedUserIds.length === 0}
            >
              <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Send Notification
            </Button>
          </div>
        </form>
      ) : null}

      {/* Sent Notifications List (Admins & Managers) */}
      {section === "sent" && canCreate ? (
        <div className="overflow-hidden rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)]">
          {sentLoading && sentItems.length === 0 ? (
            <IssmLoader
              variant="section"
              label="Loading sent notifications…"
              className="m-4 min-h-[10rem]"
            />
          ) : sentItems.length === 0 ? (
            <div className="p-10 text-center">
              <Send className="mx-auto h-7 w-7 text-[var(--issm-muted)]" aria-hidden />
              <p className="mt-2 text-sm font-semibold text-[var(--issm-ink)]">
                No sent notifications yet
              </p>
              <p className="mt-1 text-xs text-[var(--issm-muted)]">
                Click &ldquo;Add Notification&rdquo; above to send an update to the Admissions team.
              </p>
            </div>
          ) : (
            <ul className="m-0 list-none divide-y divide-[var(--issm-line)] p-0">
              {sentItems.map((item) => (
                <li
                  key={item.eventId}
                  className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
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
                      <span className="inline-flex items-center gap-1 rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--issm-muted)]">
                        <Users className="h-3 w-3" aria-hidden />
                        {ADMISSIONS_NOTIFICATION_AUDIENCE_LABELS[item.audience]}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-xs text-[var(--issm-muted)]">
                      {item.bodyText}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--issm-muted)]">
                      Sent by {item.senderName} ·{" "}
                      {formatDisplayDateTime(item.createdAt, { timeZone: "Asia/Kolkata" })} IST
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] px-2 py-1 font-medium text-[var(--issm-ink)]">
                      Delivered: {item.deliveredCount}
                    </span>
                    <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 font-medium text-emerald-800">
                      Read: {item.readCount}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        /* Inbox List (All Admissions Staff) */
        <>
          <div className="overflow-hidden rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)]">
            {!enabled ? (
              <div className="p-8 text-center">
                <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
                  Personal inbox is disabled in this environment
                </p>
                <p className="mt-1 text-xs text-[var(--issm-muted)]">
                  Switch to Sent Notifications or use Add Notification above.
                </p>
              </div>
            ) : loading && items.length === 0 ? (
              <IssmLoader
                variant="section"
                label="Loading notifications…"
                className="m-4 min-h-[12rem]"
              />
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

          {enabled && total > pageSize ? (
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
        </>
      )}
    </div>
  );
}
