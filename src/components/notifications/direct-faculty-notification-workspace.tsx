"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, History, Inbox, Search, Send, Users, X } from "lucide-react";
import { NotificationInbox } from "@/components/notifications/notification-inbox";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IssmLoader } from "@/components/ux/issm-loader";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  DIRECT_FACULTY_MESSAGE_MAX,
  DIRECT_FACULTY_TITLE_MAX,
  SAFE_FACULTY_DESTINATION_PRESETS,
  validateDirectFacultyNotificationInput,
  type AuthorizedFacultyRecipient,
  type DirectFacultySelectionMode,
  type SentDirectFacultyNotification,
} from "@/lib/notifications/direct-faculty";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "@/types/notifications";

type TabKey = "inbox" | "send" | "history";

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `df_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
}

export function DirectFacultyNotificationWorkspace({
  inboxItems,
  initialRecipients,
  initialHistory,
  inboxLoadError,
  directLoadError,
  senderRoleLabel,
}: {
  inboxItems: NotificationItem[];
  initialRecipients: AuthorizedFacultyRecipient[];
  initialHistory: SentDirectFacultyNotification[];
  inboxLoadError?: string;
  directLoadError?: string;
  senderRoleLabel: "Academics Admin" | "Coordinator";
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("inbox");
  const [recipients] = useState<AuthorizedFacultyRecipient[]>(initialRecipients);
  const [history, setHistory] = useState<SentDirectFacultyNotification[]>(initialHistory);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(directLoadError ?? null);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);

  // Composer state
  const [selectionMode, setSelectionMode] = useState<DirectFacultySelectionMode>("SELECTED");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [campusFilter, setCampusFilter] = useState<string>("ALL");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [destinationPreset, setDestinationPreset] = useState<string>(
    SAFE_FACULTY_DESTINATION_PRESETS[0].path,
  );
  const [customDestination, setCustomDestination] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [formError, setFormError] = useState<string | null>(null);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const availableCampuses = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of recipients) {
      r.campusIds.forEach((id, idx) => {
        const name = r.campusNames[idx] || id;
        if (id && !map.has(id)) map.set(id, name);
      });
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [recipients]);

  const filteredRecipients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recipients.filter((r) => {
      if (campusFilter !== "ALL" && !r.campusIds.includes(campusFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        r.employeeId.toLowerCase().includes(q) ||
        r.facultyRole.toLowerCase().includes(q) ||
        (r.department ?? "").toLowerCase().includes(q) ||
        r.campusNames.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [recipients, searchQuery, campusFilter]);

  const targetRecipients = useMemo(() => {
    if (selectionMode === "ALL") {
      return campusFilter === "ALL"
        ? recipients
        : recipients.filter((r) => r.campusIds.includes(campusFilter));
    }
    return recipients.filter((r) => selectedIds.has(r.facultyProfileId));
  }, [selectionMode, recipients, selectedIds, campusFilter]);

  const resolvedCtaPath = useMemo(() => {
    if (destinationPreset === "__custom__") {
      return customDestination.trim();
    }
    return destinationPreset;
  }, [destinationPreset, customDestination]);

  function toggleRecipient(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of filteredRecipients) next.add(r.facultyProfileId);
      return next;
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function handleOpenConfirm() {
    setFormError(null);
    setSendSuccess(null);

    if (targetRecipients.length === 0) {
      setFormError(
        selectionMode === "ALL"
          ? "No authorized faculty members are available in your scope."
          : "Select at least one authorized faculty member.",
      );
      return;
    }

    const check = validateDirectFacultyNotificationInput({
      selectionMode,
      facultyProfileIds: selectionMode === "SELECTED" ? [...selectedIds] : [],
      title,
      message,
      ctaPath: resolvedCtaPath,
      idempotencyKey,
      campusId: campusFilter !== "ALL" ? campusFilter : null,
    });

    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    setConfirmOpen(true);
  }

  async function refreshHistory() {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch("/api/academics/notifications/direct-faculty?limit=25", {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as
        | { items?: SentDirectFacultyNotification[]; error?: string }
        | null;
      if (!res.ok) {
        setHistoryError(json?.error || "Could not load sent notification history.");
        return;
      }
      setHistory(Array.isArray(json?.items) ? json.items : []);
    } catch {
      setHistoryError("Could not load sent notification history.");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleConfirmSend() {
    if (submitting) return;
    setSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch("/api/academics/notifications/direct-faculty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectionMode,
          facultyProfileIds: selectionMode === "SELECTED" ? [...selectedIds] : [],
          title,
          message,
          ctaPath: resolvedCtaPath || null,
          idempotencyKey,
          campusId: campusFilter !== "ALL" ? campusFilter : null,
        }),
      });

      const json = (await res.json().catch(() => null)) as
        | { eventId?: string; recipientCount?: number; deduplicated?: boolean; error?: string }
        | null;

      if (!res.ok) {
        setConfirmOpen(false);
        setFormError(json?.error || "Notification could not be sent.");
        return;
      }

      const count = Number(json?.recipientCount ?? targetRecipients.length);
      setConfirmOpen(false);
      setSendSuccess(
        json?.deduplicated
          ? `Notification was already sent to ${count} faculty ${count === 1 ? "member" : "members"} (duplicate prevented).`
          : `Notification sent to ${count} faculty ${count === 1 ? "member" : "members"}.`,
      );
      setTitle("");
      setMessage("");
      setSelectedIds(new Set());
      setIdempotencyKey(createIdempotencyKey());
      void refreshHistory();
    } catch {
      setConfirmOpen(false);
      setFormError("Network error while sending notification. You can safely retry without duplicating.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4" data-direct-faculty-notifications="true">
      <div
        className="flex flex-wrap items-center gap-2 border-b border-[var(--issm-line)] pb-3"
        role="tablist"
        aria-label="Notifications sections"
      >
        <Button
          type="button"
          size="compact"
          variant={activeTab === "inbox" ? "default" : "outline"}
          role="tab"
          aria-selected={activeTab === "inbox"}
          onClick={() => setActiveTab("inbox")}
        >
          <Inbox className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Inbox ({inboxItems.length})
        </Button>
        <Button
          type="button"
          size="compact"
          variant={activeTab === "send" ? "default" : "outline"}
          role="tab"
          aria-selected={activeTab === "send"}
          onClick={() => setActiveTab("send")}
          data-tab-send-notification="true"
        >
          <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Send Notification
        </Button>
        <Button
          type="button"
          size="compact"
          variant={activeTab === "history" ? "default" : "outline"}
          role="tab"
          aria-selected={activeTab === "history"}
          onClick={() => {
            setActiveTab("history");
            if (history.length === 0 && !historyLoading) {
              void refreshHistory();
            }
          }}
          data-tab-sent-history="true"
        >
          <History className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Sent History ({history.length})
        </Button>
      </div>

      {activeTab === "inbox" ? (
        <Card>
          <CardHeader>
            <CardTitle>Inbox</CardTitle>
            <CardDescription>Your notifications only. Newest first.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {inboxLoadError ? (
              <p role="alert" className="text-[13px] text-destructive">
                {inboxLoadError}
              </p>
            ) : null}
            <NotificationInbox items={inboxItems} />
          </CardContent>
        </Card>
      ) : null}

      {activeTab === "send" ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-6">
            <CardHeader>
              <CardTitle>Select Faculty Recipients</CardTitle>
              <CardDescription>
                Showing active faculty authorized for your {senderRoleLabel} scope.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {directLoadError ? (
                <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
                  {directLoadError}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Recipient selection mode">
                <Button
                  type="button"
                  size="compact"
                  variant={selectionMode === "SELECTED" ? "default" : "outline"}
                  onClick={() => setSelectionMode("SELECTED")}
                >
                  Select Faculty ({selectedIds.size})
                </Button>
                <Button
                  type="button"
                  size="compact"
                  variant={selectionMode === "ALL" ? "default" : "outline"}
                  onClick={() => setSelectionMode("ALL")}
                >
                  <Users className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  All Authorized Faculty (
                  {campusFilter === "ALL"
                    ? recipients.length
                    : recipients.filter((r) => r.campusIds.includes(campusFilter)).length}
                  )
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--issm-muted)]"
                    aria-hidden
                  />
                  <Input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, ID, campus, or role…"
                    className="pl-8"
                    aria-label="Search faculty recipients"
                  />
                </div>
                {availableCampuses.length > 1 ? (
                  <select
                    value={campusFilter}
                    onChange={(e) => setCampusFilter(e.target.value)}
                    aria-label="Filter by campus"
                    className="h-9 rounded-md border border-[var(--issm-line)] bg-white px-2.5 text-[13px] text-[var(--issm-ink)]"
                  >
                    <option value="ALL">All Campuses</option>
                    {availableCampuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>

              {selectionMode === "SELECTED" && filteredRecipients.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--issm-muted)]">
                  <span>
                    {selectedIds.size} of {recipients.length} selected
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={selectAllFiltered}
                      className="font-medium text-primary hover:underline"
                    >
                      Select visible ({filteredRecipients.length})
                    </button>
                    {selectedIds.size > 0 ? (
                      <button
                        type="button"
                        onClick={clearSelection}
                        className="font-medium text-[var(--issm-muted)] hover:underline"
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {filteredRecipients.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
                  No authorized faculty members match your filter.
                </p>
              ) : (
                <ul className="max-h-[360px] space-y-1.5 overflow-y-auto pr-1" data-faculty-recipient-list="true">
                  {filteredRecipients.map((faculty) => {
                    const checked =
                      selectionMode === "ALL" || selectedIds.has(faculty.facultyProfileId);
                    return (
                      <li key={faculty.facultyProfileId}>
                        <label
                          className={cn(
                            "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                            checked
                              ? "border-[var(--issm-brand)]/40 bg-rose-50/30"
                              : "border-[var(--issm-line)] bg-white hover:bg-slate-50/70",
                          )}
                        >
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4 rounded border-slate-300"
                            checked={checked}
                            disabled={selectionMode === "ALL"}
                            onChange={() => toggleRecipient(faculty.facultyProfileId)}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-semibold text-[var(--issm-ink)]">
                                {faculty.fullName}
                              </span>
                              <span className="text-[11px] text-[var(--issm-muted)]">
                                {faculty.employeeId}
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--issm-muted)]">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                                {faculty.facultyRole}
                              </span>
                              {faculty.campusNames.length > 0 ? (
                                <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-700">
                                  {faculty.campusNames.join(", ")}
                                </span>
                              ) : null}
                              {faculty.department ? <span>{faculty.department}</span> : null}
                            </div>
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-6">
            <CardHeader>
              <CardTitle>Compose Notification</CardTitle>
              <CardDescription>
                Plain-text message delivered directly to selected faculty inboxes.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {sendSuccess ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[13px] text-emerald-900"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                  <span>{sendSuccess}</span>
                </div>
              ) : null}

              {formError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"
                >
                  {formError}
                </p>
              ) : null}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="direct-faculty-title">Title</Label>
                  <span className="text-[11px] text-[var(--issm-muted)]">
                    {title.trim().length}/{DIRECT_FACULTY_TITLE_MAX}
                  </span>
                </div>
                <Input
                  id="direct-faculty-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={DIRECT_FACULTY_TITLE_MAX}
                  placeholder="e.g., Internal marks submission reminder"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="direct-faculty-message">Message</Label>
                  <span className="text-[11px] text-[var(--issm-muted)]">
                    {message.trim().length}/{DIRECT_FACULTY_MESSAGE_MAX}
                  </span>
                </div>
                <textarea
                  id="direct-faculty-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={DIRECT_FACULTY_MESSAGE_MAX}
                  rows={5}
                  placeholder="Write a clear plain-text message for the selected faculty members…"
                  className="w-full rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-[13px] text-[var(--issm-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--issm-brand)]/30"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="direct-faculty-destination">Destination Link (Optional)</Label>
                <select
                  id="direct-faculty-destination"
                  value={destinationPreset}
                  onChange={(e) => setDestinationPreset(e.target.value)}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-2.5 text-[13px] text-[var(--issm-ink)]"
                >
                  {SAFE_FACULTY_DESTINATION_PRESETS.map((preset) => (
                    <option key={preset.path} value={preset.path}>
                      {preset.label} ({preset.path})
                    </option>
                  ))}
                  <option value="__custom__">Custom internal Faculty route…</option>
                </select>
                {destinationPreset === "__custom__" ? (
                  <Input
                    value={customDestination}
                    onChange={(e) => setCustomDestination(e.target.value)}
                    placeholder="/academics/faculty/marks"
                    aria-label="Custom internal Faculty destination path"
                  />
                ) : null}
                <p className="text-[11px] text-[var(--issm-muted)]">
                  Restricted to safe internal Faculty Academics routes only.
                </p>
              </div>

              <div className="rounded-lg border border-[var(--issm-line)] bg-slate-50/70 p-3">
                <p className="m-0 text-[12px] font-semibold text-[var(--issm-ink)]">
                  Recipients ready ({targetRecipients.length})
                </p>
                {targetRecipients.length === 0 ? (
                  <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
                    Select one or more faculty members on the left, or choose All Authorized Faculty.
                  </p>
                ) : (
                  <ul className="mt-2 max-h-[110px] space-y-1 overflow-y-auto text-[12px] text-[var(--issm-muted)]">
                    {targetRecipients.slice(0, 10).map((r) => (
                      <li key={r.facultyProfileId} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[var(--issm-ink)]">{r.fullName}</span>
                        <span>· {r.facultyRole}</span>
                        {r.campusNames.length > 0 ? (
                          <span>· {r.campusNames.join(", ")}</span>
                        ) : null}
                      </li>
                    ))}
                    {targetRecipients.length > 10 ? (
                      <li className="italic">
                        …and {targetRecipients.length - 10} more faculty members
                      </li>
                    ) : null}
                  </ul>
                )}
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={handleOpenConfirm}
                  disabled={submitting || targetRecipients.length === 0}
                >
                  <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  Review &amp; Send ({targetRecipients.length})
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "history" ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Sent Direct Faculty Notifications</CardTitle>
              <CardDescription>
                Recipient counts and live delivery/read status for notifications sent to faculty.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={historyLoading}
              onClick={() => void refreshHistory()}
            >
              {historyLoading ? "Refreshing…" : "Refresh"}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {historyError ? (
              <p role="alert" className="text-[13px] text-destructive">
                {historyError}
              </p>
            ) : null}
            {historyLoading && history.length === 0 ? (
              <IssmLoader variant="section" label="Loading sent notification history…" />
            ) : history.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
                No direct faculty notifications have been sent yet.
              </p>
            ) : (
              <ul className="space-y-3" data-sent-history-list="true">
                {history.map((item) => {
                  const expanded = expandedEventId === item.eventId;
                  return (
                    <li
                      key={item.eventId}
                      className="rounded-lg border border-[var(--issm-line)] bg-white p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="m-0 text-[14px] font-semibold text-[var(--issm-ink)]">
                              {item.title}
                            </p>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {item.selectionMode === "ALL" ? "All Authorized" : "Selected"}
                            </span>
                          </div>
                          <p className="m-0 text-[13px] text-[var(--issm-muted)]">{item.bodyText}</p>
                          <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                            Sent by {item.senderName}
                            {item.ctaPath ? ` · Link: ${item.ctaPath}` : ""}
                          </p>
                        </div>
                        <time
                          dateTime={item.createdAt}
                          className="shrink-0 text-[12px] text-[var(--issm-muted)]"
                        >
                          {formatDisplayDateTime(item.createdAt)}
                        </time>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-2.5 text-[12px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                            Recipients: {item.recipientCount}
                          </span>
                          <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700">
                            Delivered: {item.deliveredCount}
                          </span>
                          <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                            Read: {item.readCount}
                          </span>
                          <span className="rounded bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                            Unread: {item.unreadCount}
                          </span>
                        </div>
                        {item.recipients.length > 0 ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="ghost"
                            onClick={() =>
                              setExpandedEventId(expanded ? null : item.eventId)
                            }
                          >
                            {expanded ? (
                              <>
                                Hide recipients <ChevronUp className="ml-1 h-3.5 w-3.5" aria-hidden />
                              </>
                            ) : (
                              <>
                                View recipients <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden />
                              </>
                            )}
                          </Button>
                        ) : null}
                      </div>

                      {expanded ? (
                        <div className="mt-3 overflow-x-auto rounded border border-[var(--issm-line)]">
                          <table className="w-full text-left text-[12px]">
                            <thead className="bg-slate-50 text-[var(--issm-muted)]">
                              <tr>
                                <th className="px-3 py-2 font-medium">Faculty</th>
                                <th className="px-3 py-2 font-medium">Campus</th>
                                <th className="px-3 py-2 font-medium">Delivery</th>
                                <th className="px-3 py-2 font-medium">Read Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--issm-line)]">
                              {item.recipients.map((rec) => (
                                <tr key={rec.userId}>
                                  <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">
                                    {rec.fullName}
                                    {rec.employeeId ? (
                                      <span className="ml-1.5 font-normal text-[var(--issm-muted)]">
                                        ({rec.employeeId})
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="px-3 py-2 text-[var(--issm-muted)]">
                                    {rec.campusNames.length > 0 ? rec.campusNames.join(", ") : "—"}
                                  </td>
                                  <td className="px-3 py-2 text-blue-700">
                                    Delivered {formatDisplayDateTime(rec.deliveredAt)}
                                  </td>
                                  <td className="px-3 py-2">
                                    {rec.readAt ? (
                                      <span className="text-emerald-700">
                                        Read {formatDisplayDateTime(rec.readAt)}
                                      </span>
                                    ) : (
                                      <span className="text-amber-700">Unread</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {confirmOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="direct-faculty-confirm-title"
          data-confirm-dialog="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-[var(--issm-line)] bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="direct-faculty-confirm-title"
                  className="m-0 text-[16px] font-semibold text-[var(--issm-ink)]"
                >
                  Confirm Direct Faculty Notification
                </h2>
                <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
                  You are about to notify{" "}
                  <strong className="text-[var(--issm-ink)]">
                    {targetRecipients.length} faculty{" "}
                    {targetRecipients.length === 1 ? "member" : "members"}
                  </strong>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
                aria-label="Close confirmation dialog"
                className="rounded p-1 text-[var(--issm-muted)] hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="mt-4 space-y-3 rounded-lg border border-[var(--issm-line)] bg-slate-50/70 p-3 text-[13px]">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Title
                </span>
                <p className="m-0 font-semibold text-[var(--issm-ink)]">{title.trim()}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Message
                </span>
                <p className="m-0 whitespace-pre-wrap text-[var(--issm-ink)]">{message.trim()}</p>
              </div>
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Destination Link
                </span>
                <p className="m-0 font-mono text-[12px] text-[var(--issm-muted)]">
                  {resolvedCtaPath || "/academics/faculty/notifications"}
                </p>
              </div>
            </div>

            <div className="mt-3">
              <p className="m-0 text-[12px] font-semibold text-[var(--issm-ink)]">
                Recipients ({targetRecipients.length})
              </p>
              <ul className="mt-1.5 max-h-[140px] space-y-1 overflow-y-auto rounded-lg border border-[var(--issm-line)] bg-white p-2.5 text-[12px]">
                {targetRecipients.map((r) => (
                  <li key={r.facultyProfileId} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-[var(--issm-ink)]">{r.fullName}</span>
                    <span className="text-[var(--issm-muted)]">
                      {r.facultyRole}
                      {r.campusNames.length > 0 ? ` · ${r.campusNames.join(", ")}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                loading={submitting}
                onClick={() => void handleConfirmSend()}
                data-confirm-send-button="true"
              >
                Confirm &amp; Send ({targetRecipients.length})
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
