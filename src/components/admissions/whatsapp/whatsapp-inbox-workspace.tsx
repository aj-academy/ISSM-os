"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { staffDeliveryErrorText } from "@/lib/admissions/staff-delivery-error";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
} from "@/components/admissions/ui";
import {
  assignWhatsAppConversationAction,
  linkWhatsAppConversationLeadAction,
  markWhatsAppConversationReadAction,
  queueWhatsAppInboxTemplateAction,
  queueWhatsAppSessionMediaReplyAction,
  queueWhatsAppSessionReplyAction,
  setWhatsAppConversationStatusAction,
  type WhatsAppInboxActionResult,
} from "@/server/actions/admissions-whatsapp-inbox";
import {
  staffDeliveryLabel,
  type WhatsAppInboxScope,
} from "@/lib/admissions/communications/whatsapp-inbox-policy";
import type {
  WhatsAppInboxConversationRow,
  WhatsAppInboxMessageRow,
  WhatsAppInboxThreadResult,
} from "@/server/services/admissions/communications/whatsapp-inbox";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";
import { cn } from "@/lib/utils";

function newOperationKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "00000000-0000-4000-8000-000000000001";
}

function formatWhen(value: string | null | undefined) {
  if (!value) return "—";
  try {
    return formatDisplayDateTime(value);
  } catch {
    return value;
  }
}

function statusTone(status: string): "neutral" | "success" | "warning" | "danger" | "info" {
  switch (status) {
    case "OPEN":
      return "success";
    case "UNMATCHED":
    case "AMBIGUOUS":
      return "warning";
    case "OPTED_OUT":
      return "danger";
    case "CLOSED":
      return "neutral";
    default:
      return "info";
  }
}

const SCOPES: Array<{ id: WhatsAppInboxScope; label: string }> = [
  { id: "MY", label: "My inbox" },
  { id: "UNASSIGNED", label: "Unassigned" },
  { id: "UNMATCHED", label: "Unmatched" },
  { id: "AMBIGUOUS", label: "Ambiguous" },
  { id: "OPEN", label: "Open" },
  { id: "CLOSED", label: "Closed" },
  { id: "ALL", label: "All" },
];

export type WhatsAppInboxWorkspaceProps = {
  items: WhatsAppInboxConversationRow[];
  total: number;
  page: number;
  pageSize: number;
  scope: WhatsAppInboxScope;
  search: string;
  selectedId: string | null;
  thread: WhatsAppInboxThreadResult | null;
  threadError?: string;
  loadError?: string;
  templates: AdmissionCommunicationTemplate[];
  staffOptions: Array<{ id: string; label: string }>;
  canManageLeadOps: boolean;
  canManageLeads: boolean;
  basePath?: string;
};

export function WhatsAppInboxWorkspace({
  items,
  total,
  page,
  pageSize,
  scope,
  search,
  selectedId,
  thread,
  threadError,
  loadError,
  templates,
  staffOptions,
  canManageLeadOps,
  basePath = "/admissions/communications/whatsapp-campaigns",
}: WhatsAppInboxWorkspaceProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // When selectedId is set from the URL, show the thread on mobile.
  // Local false only while the user taps "Back to inbox" without clearing ?c yet.
  const [mobileListOverride, setMobileListOverride] = useState(false);
  const mobileShowThread = Boolean(selectedId) && !mobileListOverride;
  const [composerMode, setComposerMode] = useState<"session" | "template" | "media">("session");
  const [operationKey, setOperationKey] = useState(newOperationKey);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");

  useEffect(() => {
    if (!selectedId || !thread) return;
    if (thread.conversation.unread_inbound_count <= 0) return;
    const fd = new FormData();
    fd.set("conversationId", selectedId);
    void markWhatsAppConversationReadAction(fd).then(() => router.refresh());
  }, [selectedId, thread, router]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) ?? null,
    [templates, templateId],
  );

  function navigate(next: {
    scope?: string;
    search?: string;
    page?: number;
    c?: string | null;
  }) {
    const params = new URLSearchParams();
    params.set("scope", next.scope ?? scope);
    const q = next.search ?? search;
    if (q) params.set("q", q);
    params.set("page", String(next.page ?? page));
    if (next.c) params.set("c", next.c);
    startTransition(() => {
      params.set("tab", "inbox");
      router.push(`${basePath}?${params.toString()}`);
    });
  }

  const [sessionResult, sessionAction, sessionPending] = useActionState(
    async (_prev: WhatsAppInboxActionResult | null, formData: FormData) => {
      const next = await queueWhatsAppSessionReplyAction(formData);
      if (next.ok) {
        setOperationKey(newOperationKey());
        router.refresh();
      }
      return next;
    },
    null,
  );
  useActionResultToast(sessionResult);

  const [templateResult, templateAction, templatePending] = useActionState(
    async (_prev: WhatsAppInboxActionResult | null, formData: FormData) => {
      const next = await queueWhatsAppInboxTemplateAction(formData);
      if (next.ok) {
        setOperationKey(newOperationKey());
        router.refresh();
      }
      return next;
    },
    null,
  );
  useActionResultToast(templateResult);

  const [mediaResult, mediaAction, mediaPending] = useActionState(
    async (_prev: WhatsAppInboxActionResult | null, formData: FormData) => {
      const next = await queueWhatsAppSessionMediaReplyAction(formData);
      if (next.ok) {
        setOperationKey(newOperationKey());
        router.refresh();
      }
      return next;
    },
    null,
  );
  useActionResultToast(mediaResult);

  const [assignResult, assignAction, assignPending] = useActionState(
    async (_prev: WhatsAppInboxActionResult | null, formData: FormData) => {
      const next = await assignWhatsAppConversationAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(assignResult);

  const [statusResult, statusAction, statusPending] = useActionState(
    async (_prev: WhatsAppInboxActionResult | null, formData: FormData) => {
      const next = await setWhatsAppConversationStatusAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(statusResult);

  const [linkResult, linkAction, linkPending] = useActionState(
    async (_prev: WhatsAppInboxActionResult | null, formData: FormData) => {
      const next = await linkWhatsAppConversationLeadAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );
  useActionResultToast(linkResult);

  const windowOpen = thread?.windowOpen ?? false;
  const canReply = thread?.canReply ?? false;
  const sendBusy = sessionPending || templatePending || mediaPending || pending;

  return (
    <div className="grid min-h-[min(72vh,760px)] gap-3 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
      <section
        className={cn(
          "flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)]",
          mobileShowThread && selectedId ? "hidden lg:flex" : "flex",
        )}
        aria-label="WhatsApp conversations"
      >
        <div className="border-b border-[var(--issm-line)] p-3">
          <div className="flex flex-wrap gap-1.5">
            {SCOPES.filter((s) => canManageLeadOps || s.id === "MY" || s.id === "OPEN" || s.id === "CLOSED").map(
              (s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => navigate({ scope: s.id, page: 1, c: null })}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-xs font-semibold transition",
                    scope === s.id
                      ? "bg-[var(--issm-navy)] text-white"
                      : "bg-[var(--issm-bg)] text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
                  )}
                >
                  {s.label}
                </button>
              ),
            )}
          </div>
          <form
            className="mt-3"
            onSubmit={(event) => {
              event.preventDefault();
              const fd = new FormData(event.currentTarget);
              navigate({ search: String(fd.get("q") ?? ""), page: 1 });
            }}
          >
            <label className="sr-only" htmlFor="wa-inbox-search">
              Search conversations
            </label>
            <input
              id="wa-inbox-search"
              name="q"
              defaultValue={search}
              placeholder="Search name or mobile"
              className="h-10 w-full rounded-md border border-[var(--issm-border)] bg-white px-3 text-sm"
            />
          </form>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loadError ? (
            <div className="p-4 text-sm text-[var(--issm-danger)]">{loadError}</div>
          ) : items.length === 0 ? (
            <div className="p-4">
              <AdmissionsEmptyState
                title="No conversations"
                description="New conversations appear after a student messages the institution number."
              />
            </div>
          ) : (
            <ul className="m-0 list-none divide-y divide-[var(--issm-line)] p-0">
              {items.map((item) => {
                const active = item.id === selectedId;
                const title =
                  item.lead_full_name ||
                  item.lead_number ||
                  `+${item.mobile_e164}`;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileListOverride(false);
                        navigate({ c: item.id });
                      }}
                      className={cn(
                        "grid w-full gap-1 px-3 py-3 text-left transition",
                        active
                          ? "bg-[var(--issm-brand-soft)]/40"
                          : "hover:bg-[var(--issm-bg)]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-[var(--issm-ink)]">
                          {title}
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--issm-muted)]">
                          {formatWhen(item.last_message_at ?? item.updated_at)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <AdmissionsStatusBadge label={item.status} tone={statusTone(item.status)} />
                        {item.unread_inbound_count > 0 ? (
                          <span className="rounded-full bg-[var(--issm-navy)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {item.unread_inbound_count}
                          </span>
                        ) : null}
                      </div>
                      <p className="m-0 truncate text-xs text-[var(--issm-muted)]">
                        {item.last_message_preview || "No messages yet"}
                      </p>
                      <p className="m-0 truncate text-[11px] text-[var(--issm-muted)]">
                        {item.programme_label || "No programme"}
                        {item.assigned_counsellor_name
                          ? ` · ${item.assigned_counsellor_name}`
                          : " · Unassigned"}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--issm-line)] px-3 py-2 text-xs text-[var(--issm-muted)]">
          <span>
            {total === 0 ? "0" : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)}`} of{" "}
            {total}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1 || pending}
              onClick={() => navigate({ page: page - 1 })}
            >
              Previous
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page * pageSize >= total || pending}
              onClick={() => navigate({ page: page + 1 })}
            >
              Next
            </Button>
          </div>
        </div>
      </section>

      <section
        className={cn(
          "min-h-0 overflow-hidden rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)]",
          !mobileShowThread || !selectedId ? "hidden lg:block" : "block",
        )}
        aria-label="Conversation thread"
      >
        {!selectedId ? (
          <div className="flex h-full min-h-[420px] items-center justify-center p-6">
            <AdmissionsEmptyState
              title="Select a conversation"
              description="Choose a thread from the inbox to view history and reply."
            />
          </div>
        ) : threadError ? (
          <div className="p-6 text-sm text-[var(--issm-danger)]">{threadError}</div>
        ) : !thread ? (
          <div className="p-6 text-sm text-[var(--issm-muted)]">Loading conversation…</div>
        ) : (
          <div className="flex h-full min-h-[420px] flex-col">
            <header className="border-b border-[var(--issm-line)] p-3 sm:p-4">
              <div className="mb-2 lg:hidden">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setMobileListOverride(true);
                    navigate({ c: null });
                  }}
                >
                  Back to inbox
                </Button>
              </div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="m-0 truncate text-base font-semibold text-[var(--issm-ink)]">
                    {thread.conversation.lead_full_name ||
                      thread.conversation.lead_number ||
                      `+${thread.conversation.mobile_e164}`}
                  </h2>
                  <p className="m-0 text-xs text-[var(--issm-muted)]">
                    +{thread.conversation.mobile_e164}
                    {thread.conversation.programme_label
                      ? ` · ${thread.conversation.programme_label}`
                      : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <AdmissionsStatusBadge
                      label={thread.conversation.status}
                      tone={statusTone(thread.conversation.status)}
                    />
                    <AdmissionsStatusBadge
                      label={
                        windowOpen
                          ? `24-hour reply window open until ${formatWhen(thread.conversation.service_window_expires_at)}`
                          : "24-hour reply window closed. Templates only."
                      }
                      tone={windowOpen ? "success" : "warning"}
                    />
                    {thread.conversation.consent_status ? (
                      <AdmissionsStatusBadge
                        label={`Consent ${thread.conversation.consent_status}`}
                        tone="neutral"
                      />
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {thread.conversation.lead_id ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admissions/leads/${thread.conversation.lead_id}`}>
                        Open lead
                      </Link>
                    </Button>
                  ) : null}
                  {thread.canAssign || thread.canReply ? (
                    <form data-issm-confirm="save" action={statusAction}>
                      <input type="hidden" name="conversationId" value={thread.conversation.id} />
                      <input
                        type="hidden"
                        name="status"
                        value={thread.conversation.status === "CLOSED" ? "OPEN" : "CLOSED"}
                      />
                      <Button type="submit" size="sm" variant="outline" disabled={statusPending}>
                        {thread.conversation.status === "CLOSED" ? "Reopen" : "Close"}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </div>
              {statusResult && !statusResult.ok ? (
                <p className="mt-2 text-xs text-[var(--issm-danger)]">{statusResult.message}</p>
              ) : null}
            </header>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
              {thread.messages.length === 0 ? (
                <AdmissionsEmptyState
                  title="No messages yet"
                  description="Inbound and outbound WhatsApp messages for this thread will appear here."
                />
              ) : (
                thread.messages.map((message) => (
                  <MessageBubble key={message.id} message={message} />
                ))
              )}
            </div>

            <div className="grid gap-3 border-t border-[var(--issm-line)] p-3 sm:p-4">
              {thread.canAssign ? (
                <AdmissionsSectionCard title="Assignment" description="Managers can assign or unassign counsellors.">
                  <form data-issm-confirm="save" action={assignAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="conversationId" value={thread.conversation.id} />
                    <label className="grid min-w-[180px] flex-1 gap-1 text-sm">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                        Counsellor
                      </span>
                      <select
                        name="counsellorUserId"
                        defaultValue={thread.conversation.assigned_counsellor_user_id ?? ""}
                        className="h-10 rounded-md border border-[var(--issm-border)] bg-white px-2"
                      >
                        <option value="">Unassigned</option>
                        {staffOptions.map((staff) => (
                          <option key={staff.id} value={staff.id}>
                            {staff.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button type="submit" size="sm" disabled={assignPending}>
                      Save assignment
                    </Button>
                  </form>
                  {assignResult ? (
                    <p
                      className={cn(
                        "m-0 mt-2 text-xs",
                        assignResult.ok ? "text-[var(--issm-success)]" : "text-[var(--issm-danger)]",
                      )}
                    >
                      {assignResult.message}
                    </p>
                  ) : null}
                </AdmissionsSectionCard>
              ) : null}

              {thread.canLinkLead ? (
                <AdmissionsSectionCard
                  title="Link lead"
                  description="Manually attach an unmatched or ambiguous number. Do not guess when multiple students share a mobile."
                >
                  <form data-issm-confirm="save" action={linkAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="conversationId" value={thread.conversation.id} />
                    <label className="grid min-w-[220px] flex-1 gap-1 text-sm">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                        Lead ID
                      </span>
                      <input
                        name="leadId"
                        required
                        placeholder="Enter the lead reference"
                        className="h-10 rounded-md border border-[var(--issm-border)] bg-white px-3"
                      />
                    </label>
                    <Button type="submit" size="sm" disabled={linkPending}>
                      Link lead
                    </Button>
                  </form>
                  {linkResult ? (
                    <p
                      className={cn(
                        "m-0 mt-2 text-xs",
                        linkResult.ok ? "text-[var(--issm-success)]" : "text-[var(--issm-danger)]",
                      )}
                    >
                      {linkResult.message}
                    </p>
                  ) : null}
                </AdmissionsSectionCard>
              ) : null}

              {canReply ? (
                <AdmissionsSectionCard
                  title="Composer"
                  description="Replies are sent by ISSM OS after they are queued."
                >
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={composerMode === "session" ? "default" : "outline"}
                      disabled={!windowOpen}
                      onClick={() => setComposerMode("session")}
                    >
                      Session text
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={composerMode === "template" ? "default" : "outline"}
                      onClick={() => setComposerMode("template")}
                    >
                      Approved template
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={composerMode === "media" ? "default" : "outline"}
                      disabled={!windowOpen}
                      onClick={() => setComposerMode("media")}
                    >
                      Media link
                    </Button>
                  </div>

                  {!windowOpen && composerMode !== "template" ? (
                    <p className="mb-3 text-xs text-[var(--issm-warning)]">
                      The 24-hour reply window is closed. Only approved templates can be queued.
                    </p>
                  ) : null}

                  {composerMode === "session" ? (
                    <form data-issm-confirm="save" action={sessionAction} className="grid gap-2">
                      <input type="hidden" name="conversationId" value={thread.conversation.id} />
                      <input type="hidden" name="operationKey" value={operationKey} />
                      <label className="grid gap-1 text-sm">
                        <span className="sr-only">Message</span>
                        <textarea
                          name="body"
                          required
                          rows={3}
                          maxLength={4096}
                          disabled={!windowOpen || sendBusy}
                          placeholder="Type a reply within the 24-hour reply window"
                          className="rounded-md border border-[var(--issm-border)] bg-white px-3 py-2"
                        />
                      </label>
                      <Button type="submit" disabled={!windowOpen || sendBusy} loading={sessionPending} loadingLabel="Queueing…">
                        Queue reply
                      </Button>
                      {sessionResult ? (
                        <p
                          className={cn(
                            "m-0 text-xs",
                            sessionResult.ok
                              ? "text-[var(--issm-success)]"
                              : "text-[var(--issm-danger)]",
                          )}
                        >
                          {sessionResult.message}
                        </p>
                      ) : null}
                    </form>
                  ) : null}

                  {composerMode === "template" ? (
                    <form data-issm-confirm="save" action={templateAction} className="grid gap-2">
                      <input type="hidden" name="conversationId" value={thread.conversation.id} />
                      <input
                        type="hidden"
                        name="leadId"
                        value={thread.conversation.lead_id ?? ""}
                      />
                      <input type="hidden" name="operationKey" value={operationKey} />
                      {!thread.conversation.lead_id ? (
                        <p className="m-0 text-xs text-[var(--issm-danger)]">
                          Link a lead before sending a template.
                        </p>
                      ) : null}
                      <label className="grid gap-1 text-sm">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                          Template
                        </span>
                        <select
                          name="templateId"
                          value={templateId}
                          onChange={(e) => setTemplateId(e.target.value)}
                          className="h-10 rounded-md border border-[var(--issm-border)] bg-white px-2"
                          required
                        >
                          {templates.map((template) => (
                            <option key={template.id} value={template.id}>
                              {template.name}
                              {template.whatsapp_template_name
                                ? ` (${template.whatsapp_template_name})`
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      {selectedTemplate ? (
                        <div className="rounded-md border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] p-3 text-xs text-[var(--issm-muted)]">
                          <p className="m-0 font-semibold text-[var(--issm-ink)]">Preview</p>
                          <p className="m-0 mt-1">
                            Meta template: {selectedTemplate.whatsapp_template_name || "—"} · Lang{" "}
                            {selectedTemplate.whatsapp_language || "en"}
                          </p>
                          <p className="m-0 mt-1">
                            Variables:{" "}
                            {Object.values(selectedTemplate.variable_map ?? {}).join(", ") || "none"}
                          </p>
                        </div>
                      ) : null}
                      <Button
                        type="submit"
                        disabled={sendBusy || !thread.conversation.lead_id || templates.length === 0}
                       loading={templatePending} loadingLabel="Queueing…">
                        Queue template
                      </Button>
                      {templateResult ? (
                        <p
                          className={cn(
                            "m-0 text-xs",
                            templateResult.ok
                              ? "text-[var(--issm-success)]"
                              : "text-[var(--issm-danger)]",
                          )}
                        >
                          {templateResult.message}
                        </p>
                      ) : null}
                    </form>
                  ) : null}

                  {composerMode === "media" ? (
                    <form data-issm-confirm="save" action={mediaAction} className="grid gap-2">
                      <input type="hidden" name="conversationId" value={thread.conversation.id} />
                      <input type="hidden" name="operationKey" value={operationKey} />
                      <label className="grid gap-1 text-sm">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                          HTTPS media link
                        </span>
                        <input
                          name="mediaLink"
                          required
                          disabled={!windowOpen || sendBusy}
                          placeholder="https://…"
                          className="h-10 rounded-md border border-[var(--issm-border)] bg-white px-3"
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <label className="grid gap-1 text-sm">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                            Type
                          </span>
                          <select
                            name="mediaType"
                            defaultValue="image"
                            className="h-10 rounded-md border border-[var(--issm-border)] bg-white px-2"
                          >
                            <option value="image">Image</option>
                            <option value="document">Document</option>
                            <option value="audio">Audio</option>
                            <option value="video">Video</option>
                          </select>
                        </label>
                        <label className="grid min-w-[160px] flex-1 gap-1 text-sm">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                            Filename (optional)
                          </span>
                          <input
                            name="filename"
                            className="h-10 rounded-md border border-[var(--issm-border)] bg-white px-3"
                          />
                        </label>
                      </div>
                      <Button type="submit" disabled={!windowOpen || sendBusy} loading={mediaPending} loadingLabel="Queueing…">
                        Queue media
                      </Button>
                      {mediaResult ? (
                        <p
                          className={cn(
                            "m-0 text-xs",
                            mediaResult.ok
                              ? "text-[var(--issm-success)]"
                              : "text-[var(--issm-danger)]",
                          )}
                        >
                          {mediaResult.message}
                        </p>
                      ) : null}
                    </form>
                  ) : null}
                </AdmissionsSectionCard>
              ) : (
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  You can view this conversation but cannot reply under your current assignment or
                  role.
                </p>
              )}

              {thread.assignmentEvents.length > 0 ? (
                <details className="rounded-md border border-[var(--issm-line)] p-3 text-xs">
                  <summary className="cursor-pointer font-semibold text-[var(--issm-ink)]">
                    Assignment history ({thread.assignmentEvents.length})
                  </summary>
                  <ul className="mt-2 space-y-1 text-[var(--issm-muted)]">
                    {thread.assignmentEvents.map((event) => (
                      <li key={event.id}>
                        {formatWhen(event.created_at)} · {event.event_type}
                        {event.notes ? ` — ${event.notes}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function MessageBubble({ message }: { message: WhatsAppInboxMessageRow }) {
  const inbound = message.direction === "INBOUND";
  return (
    <div className={cn("flex", inbound ? "justify-start" : "justify-end")}>
      <div
        className={cn(
          "max-w-[min(100%,420px)] rounded-2xl px-3 py-2 text-sm",
          inbound
            ? "rounded-bl-md bg-[var(--issm-bg)] text-[var(--issm-ink)]"
            : "rounded-br-md bg-[var(--issm-navy)] text-white",
        )}
      >
        <p className="m-0 whitespace-pre-wrap break-words">
          {message.body_text ||
            (message.message_type === "IMAGE"
              ? "Image"
              : message.message_type === "DOCUMENT"
                ? "Document"
                : message.message_type === "AUDIO"
                  ? "Audio"
                  : message.message_type === "VIDEO"
                    ? "Video"
                    : message.message_type === "BUTTON"
                      ? "Button reply"
                      : message.message_type === "LIST"
                        ? "List reply"
                        : message.message_type)}
        </p>
        {message.media_id ? (
          <p className="m-0 mt-1">
            <a
              href={`/api/admissions/whatsapp/media/${message.id}`}
              className={cn(
                "underline underline-offset-2",
                inbound ? "text-[var(--issm-navy)]" : "text-white",
              )}
              target="_blank"
              rel="noreferrer"
            >
              Open media securely
            </a>
          </p>
        ) : null}
        <div
          className={cn(
            "mt-1 flex flex-wrap gap-x-2 text-[10px]",
            inbound ? "text-[var(--issm-muted)]" : "text-white/80",
          )}
        >
          <span>{formatWhen(message.provider_timestamp ?? message.created_at)}</span>
          {!inbound ? (
            <span>
              {staffDeliveryLabel(message.delivery_status)}
              {message.sent_by_name ? ` · ${message.sent_by_name}` : ""}
            </span>
          ) : null}
          {message.delivery_status === "FAILED" && message.last_error_message ? (
            <span>{staffDeliveryErrorText(null, message.last_error_message)}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
