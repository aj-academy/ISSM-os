"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { Check, Copy, PanelRightOpen, Pencil } from "lucide-react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import {
  AdmissionsStatusBadge,
  toneForLeadStatus,
} from "@/components/admissions/ui";
import { LeadListContactActions } from "@/components/admissions/lead-list-contact-actions";
import { LeadRowMoreMenu } from "@/components/admissions/lead-row-more-menu";
import {
  formatLeadListSource,
  leadListJourney,
  type LeadListSourceExtras,
} from "@/lib/admissions/lead-list-presentation";
import {
  ADMISSION_LEAD_DELETE_MAX_SELECTION,
  admissionLeadDeleteSelectionLimitMessage,
} from "@/lib/admissions/lead-deletion-limits";
import {
  LEAD_DESK_DEFAULT_PAGE_SIZE,
  LEAD_DESK_PAGE_SIZES,
  encodeLeadDeskSortParam,
  parseLeadDeskSortParam,
} from "@/lib/admissions/lead-desk-table";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import {
  admissionLeadDisplayName,
  admissionLeadSourceLabel,
  type AdmissionLeadListItem,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

function formatDateTime(value: string | null, timeZone?: string | null) {
  return formatAdmissionDateTime(value, timeZone);
}

function civilDateInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function addCivilDays(civil: string, days: number) {
  const [year, month, day] = civil.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function followUpLabel(
  value: string | null,
  timeZone?: string | null,
): { label: string; tone: "danger" | "warning" | "info" | "neutral" } {
  if (!value) return { label: "—", tone: "neutral" };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { label: "—", tone: "neutral" };
  const trimmed = timeZone?.trim() ?? "";
  const zone = trimmed && isValidIanaTimeZone(trimmed) ? trimmed : "UTC";
  const formatted = formatDateTime(value, zone);
  const due = civilDateInZone(date, zone);
  const today = civilDateInZone(new Date(), zone);
  if (due < today) return { label: `Overdue · ${formatted}`, tone: "danger" };
  if (due === today) return { label: `Today · ${formatted}`, tone: "warning" };
  if (due === addCivilDays(today, 1)) return { label: `Tomorrow · ${formatted}`, tone: "info" };
  return { label: formatted, tone: "neutral" };
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0].slice(0, 1)}${parts[1].slice(0, 1)}`.toUpperCase();
}

function LeadIdentityField({
  label,
  value,
  mono = false,
  emphasize = false,
  valueClassName,
}: {
  label: string;
  value: string;
  mono?: boolean;
  emphasize?: boolean;
  valueClassName?: string;
}) {
  const display = value.trim() || "—";
  return (
    <span className="block whitespace-nowrap text-left leading-snug">
      <span className="text-[10px] font-medium text-[var(--issm-muted)]">{label} : </span>
      <span
        className={cn(
          "text-[11px] text-[var(--issm-ink)]",
          mono && "font-mono text-[10px] tracking-tight",
          emphasize && "text-[12px] font-semibold",
          valueClassName,
        )}
        title={display === "—" ? undefined : display}
      >
        {display}
      </span>
    </span>
  );
}

function LeadMobileCopyField({ mobile }: { mobile: string }) {
  const [copied, setCopied] = useState(false);
  const display = mobile.trim() || "—";
  const canCopy = Boolean(mobile.trim());

  async function copyNumber(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!canCopy) return;
    try {
      await navigator.clipboard.writeText(mobile.trim());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="flex items-center gap-1 whitespace-nowrap text-left leading-snug">
      <span className="text-[10px] font-medium text-[var(--issm-muted)]">Mob No : </span>
      <span className="text-[11px] text-[var(--issm-ink)]" title={display === "—" ? undefined : display}>
        {display}
      </span>
      {canCopy ? (
        <button
          type="button"
          className={cn(
            "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] transition-colors",
            copied
              ? "text-[var(--issm-green)]"
              : "text-[var(--issm-muted)] hover:bg-[var(--issm-bg)] hover:text-[var(--issm-ink)]",
          )}
          title={copied ? "Copied" : "Copy mobile number"}
          aria-label={copied ? "Mobile number copied" : "Copy mobile number"}
          onClick={(event) => void copyNumber(event)}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden />
          )}
        </button>
      ) : null}
    </span>
  );
}

function LeadListActionIcon({
  title,
  disabled,
  className,
  children,
  ...props
}: ComponentProps<"button"> & { title: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      title={title}
      disabled={disabled}
      className={cn("h-8 w-8 shrink-0 px-0", className)}
      {...props}
    >
      {children}
      <span className="sr-only">{title}</span>
    </Button>
  );
}

export type LeadDeskDataTableProps = {
  leads: AdmissionLeadListItem[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  sortParam: string | null;
  pending?: boolean;
  deskId?: string;
  timeZone?: string | null;
  canSelectLeads: boolean;
  canAssignLeads: boolean;
  canManageLeads: boolean;
  canSendStudentRecordEmail: boolean;
  institutionId: string;
  selectedLeadIds: Set<string>;
  sourceExtrasByLeadId: Record<string, LeadListSourceExtras>;
  onToggleLead: (leadId: string) => void;
  /** Select the first `count` selectable leads in the current date-range filters (may fetch beyond the page). */
  onSelectByCount: (count: number) => void | Promise<void>;
  onClearSelection: () => void;
  onOpenDesk: (leadId: string) => void;
  onAssign: (input: {
    leadId: string;
    leadLabel: string;
    currentOwnerId: string | null;
    currentOwnerName: string | null;
  }) => void;
  onWhatsAppCompose: (lead: AdmissionLeadListItem) => void;
  onEmailCompose?: (lead: AdmissionLeadListItem) => void;
  onArchived?: () => void | Promise<void>;
  onQueryChange: (query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) => void;
  toolbarLeft?: ReactNode;
};

export function LeadDeskDataTable({
  leads,
  total,
  page,
  pageSize,
  search,
  sortParam,
  pending = false,
  deskId = "",
  timeZone = null,
  canSelectLeads,
  canAssignLeads,
  canManageLeads,
  canSendStudentRecordEmail,
  institutionId,
  selectedLeadIds,
  sourceExtrasByLeadId,
  onToggleLead,
  onSelectByCount,
  onClearSelection,
  onOpenDesk,
  onAssign,
  onWhatsAppCompose,
  onEmailCompose,
  onArchived,
  onQueryChange,
  toolbarLeft,
}: LeadDeskDataTableProps) {
  const searchTimerRef = useRef<number | null>(null);
  const selectCountInputRef = useRef<HTMLInputElement | null>(null);
  const [selectPanelOpen, setSelectPanelOpen] = useState(false);
  const [selectCountDraft, setSelectCountDraft] = useState("");
  const [selectCountError, setSelectCountError] = useState<string | null>(null);
  const [rangeLimitOpen, setRangeLimitOpen] = useState(false);
  const [selectApplying, setSelectApplying] = useState(false);
  const serverSort = useMemo(() => parseLeadDeskSortParam(sortParam), [sortParam]);
  const bulkSelectable = useMemo(
    () => leads.filter((lead) => lead.status !== "CONVERTED"),
    [leads],
  );
  const rangeTotal = Math.max(0, total);
  const hasSelection = selectedLeadIds.size > 0;

  useEffect(() => {
    return () => {
      if (searchTimerRef.current != null) window.clearTimeout(searchTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!selectPanelOpen) return;
    const id = window.setTimeout(() => selectCountInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [selectPanelOpen]);

  function openSelectPanel() {
    setSelectCountDraft(hasSelection ? String(selectedLeadIds.size) : "");
    setSelectCountError(null);
    setSelectPanelOpen(true);
  }

  async function applySelectCount() {
    const raw = selectCountDraft.trim();
    if (!raw) {
      setSelectCountError("Enter how many leads to select.");
      return;
    }
    if (!/^\d+$/.test(raw)) {
      setSelectCountError("Enter a whole number only.");
      return;
    }
    const count = Number(raw);
    if (count < 1) {
      setSelectCountError("Enter at least 1.");
      return;
    }
    if (count > ADMISSION_LEAD_DELETE_MAX_SELECTION) {
      setSelectCountError(admissionLeadDeleteSelectionLimitMessage());
      return;
    }
    if (count > rangeTotal) {
      setSelectPanelOpen(false);
      setRangeLimitOpen(true);
      return;
    }
    setSelectApplying(true);
    setSelectCountError(null);
    try {
      await Promise.resolve(onSelectByCount(count));
      setSelectPanelOpen(false);
    } catch {
      setSelectCountError("Could not select leads. Try again.");
    } finally {
      setSelectApplying(false);
    }
  }

  const columns = useMemo<IssmDataTableColumn<AdmissionLeadListItem>[]>(() => {
    const cols: IssmDataTableColumn<AdmissionLeadListItem>[] = [
      {
        key: "name",
        label: "Lead",
        getValue: (row) =>
          `${row.lead_number} ${admissionLeadDisplayName(row)} ${row.mobile ?? ""}`,
      },
      {
        key: "mobile",
        label: "Email",
        getValue: (row) => row.email ?? "",
      },
      {
        key: "programme",
        label: "Programme",
        getValue: (row) => row.programme_code ?? "",
        className: "hidden lg:table-cell",
      },
      {
        key: "source",
        label: "Source / Vendor",
        getValue: (row) =>
          row.source_vendor_label ?? admissionLeadSourceLabel(row.source),
        className: "hidden lg:table-cell",
      },
      {
        key: "added_by",
        label: "Added by",
        getValue: (row) => row.added_by_label ?? "",
        className: "hidden xl:table-cell",
      },
      {
        key: "assigned",
        label: "Assigned",
        getValue: (row) => row.assigned_to_name ?? "Unassigned",
      },
      {
        key: "status",
        label: "Status",
        getValue: (row) => row.status,
      },
      {
        key: "journey",
        label: "Journey",
        getValue: (row) => leadListJourney(row).label,
        className: "hidden md:table-cell",
      },
      {
        key: "follow_up",
        label: "Next Follow-up",
        getValue: (row) => row.next_follow_up_at ?? "",
      },
      {
        key: "updated_at",
        label: "Updated",
        getValue: (row) => row.updated_at ?? "",
        className: "hidden xl:table-cell",
      },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
      },
    ];
    return cols;
  }, []);

  const leadingSelectColumn = useMemo(() => {
    if (!canSelectLeads) return undefined;
    return {
      header: <span className="sr-only">Select</span>,
      className: "w-10",
      cell: (lead: AdmissionLeadListItem) =>
        lead.status !== "CONVERTED" ? (
          <input
            type="checkbox"
            className="cursor-pointer"
            aria-label={`Select lead ${lead.lead_number}`}
            checked={selectedLeadIds.has(lead.id)}
            onChange={() => onToggleLead(lead.id)}
          />
        ) : null,
    };
  }, [canSelectLeads, onToggleLead, selectedLeadIds]);

  function emitQuery(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const searchChanged = next.search.trim() !== search.trim();
    if (searchChanged) {
      if (searchTimerRef.current != null) window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = window.setTimeout(() => {
        onQueryChange(next);
      }, 300);
      return;
    }
    if (searchTimerRef.current != null) window.clearTimeout(searchTimerRef.current);
    onQueryChange(next);
  }

  return (
    <div className="lead-desk-datatable space-y-2">
      {toolbarLeft ? <div className="flex flex-wrap items-center gap-2">{toolbarLeft}</div> : null}
      <IssmDataTable
        tableId="admissions-lead-desk"
        mode="server"
        columnSort={false}
        preserveDataOnLoading
        rows={leads}
        columns={columns}
        getRowKey={(row) => row.id}
        defaultPageSize={LEAD_DESK_DEFAULT_PAGE_SIZE}
        pageSizeOptions={LEAD_DESK_PAGE_SIZES}
        serverTotal={total}
        serverPage={page}
        serverPageSize={pageSize}
        serverSearch={search}
        serverSort={serverSort}
        loading={pending}
        hasActiveSearch={Boolean(search.trim())}
        searchPlaceholder="Search name, mobile, lead ID…"
        emptyMessage="No leads found."
        noMatchMessage="No leads matched your search."
        onServerQueryChange={emitQuery}
        leadingBeforeSno={leadingSelectColumn}
        toolbarEnd={
          canSelectLeads && bulkSelectable.length > 0 ? (
            <div className="relative flex items-center gap-1.5">
              {hasSelection ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-9 shrink-0 rounded-[2px] px-2 text-[12px] font-semibold text-[var(--issm-muted)]"
                  onClick={onClearSelection}
                  data-testid="lead-desk-clear-selection"
                >
                  Clear ({selectedLeadIds.size})
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant={selectPanelOpen ? "outline" : "default"}
                className="h-9 shrink-0 rounded-[2px] px-3 text-[12px] font-semibold"
                onClick={() => (selectPanelOpen ? setSelectPanelOpen(false) : openSelectPanel())}
                aria-expanded={selectPanelOpen}
                aria-controls="lead-desk-select-count-panel"
                data-testid="lead-desk-select-all"
              >
                Select
              </Button>
              {selectPanelOpen ? (
                <div
                  id="lead-desk-select-count-panel"
                  role="dialog"
                  aria-label="Select leads by count"
                  className="absolute right-0 top-[calc(100%+0.35rem)] z-30 w-[15.5rem] rounded-[2px] border border-[var(--issm-line)] bg-white p-3 shadow-md"
                  data-testid="lead-desk-select-count-panel"
                >
                  <label
                    htmlFor="lead-desk-select-count-input"
                    className="block text-[11px] font-semibold text-[var(--issm-ink)]"
                  >
                    How many leads to select?
                  </label>
                  <input
                    ref={selectCountInputRef}
                    id="lead-desk-select-count-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={selectCountDraft}
                    placeholder={`1–${rangeTotal || bulkSelectable.length}`}
                    aria-invalid={Boolean(selectCountError)}
                    className="mt-1.5 h-9 w-full rounded-[2px] border border-[var(--issm-line)] px-2 text-[13px] outline-none focus:border-[var(--issm-brand)]"
                    data-testid="lead-desk-select-count-input"
                    onChange={(event) => {
                      setSelectCountDraft(event.target.value.replace(/[^\d]/g, ""));
                      setSelectCountError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        applySelectCount();
                      }
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setSelectPanelOpen(false);
                      }
                    }}
                  />
                  <p className="mt-1 text-[10px] text-[var(--issm-muted)]">
                    Current date range has {rangeTotal.toLocaleString()} lead
                    {rangeTotal === 1 ? "" : "s"}.
                  </p>
                  {selectCountError ? (
                    <p className="mt-1 text-[11px] font-semibold text-[var(--issm-danger)]" role="alert">
                      {selectCountError}
                    </p>
                  ) : null}
                  <div className="mt-2.5 flex justify-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 rounded-[2px] px-2 text-[11px]"
                      disabled={selectApplying}
                      onClick={() => setSelectPanelOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 rounded-[2px] px-3 text-[11px] font-semibold"
                      disabled={selectApplying}
                      onClick={() => void applySelectCount()}
                      data-testid="lead-desk-select-count-apply"
                    >
                      {selectApplying ? "Selecting…" : "Select"}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null
        }
        renderRow={(lead) => {
          const deskOpen = deskId === lead.id;
          const fu = followUpLabel(lead.next_follow_up_at, timeZone);
          const name = admissionLeadDisplayName(lead);
          const journey = leadListJourney(lead);
          const sourceView = formatLeadListSource(
            lead.source_vendor_label ?? admissionLeadSourceLabel(lead.source),
            sourceExtrasByLeadId[lead.id],
          );
          const addedBy = lead.added_by_label ?? "—";
          return (
            <>
              <td className="min-w-[11rem] align-top">
                <div className="space-y-0.5 text-left">
                  <span className="block whitespace-nowrap text-left leading-snug">
                    <span className="text-[10px] font-medium text-[var(--issm-muted)]">ID : </span>
                    <button
                      type="button"
                      className="font-mono text-[10px] font-semibold tracking-tight text-[var(--issm-brand)] underline-offset-2 hover:underline"
                      onClick={() => onOpenDesk(lead.id)}
                      aria-label={`Open lead ${lead.lead_number || name}`}
                      title="Open lead desk"
                    >
                      {(lead.lead_number ?? "").trim() || "—"}
                    </button>
                  </span>
                  <LeadIdentityField label="Name" value={name} emphasize />
                  <LeadMobileCopyField mobile={lead.mobile ?? ""} />
                </div>
              </td>
              <td>
                {lead.email?.trim() ? (
                  <span
                    className="block max-w-[10rem] truncate text-[11px] text-[var(--issm-ink)]"
                    title={lead.email}
                  >
                    {lead.email}
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--issm-muted)]">—</span>
                )}
              </td>
              <td className="hidden max-w-[7rem] truncate text-[11px] lg:table-cell">
                {lead.programme_code ?? "—"}
              </td>
              <td className="hidden max-w-[9rem] text-[11px] lg:table-cell" title={sourceView.title}>
                <span className="inline-flex max-w-full flex-col gap-0.5">
                  <span className="truncate rounded bg-[var(--issm-bg)] px-1.5 py-0.5 font-medium text-[var(--issm-ink)]">
                    {sourceView.primary}
                  </span>
                  {lead.creation_method_label ? (
                    <span className="truncate text-[10px] text-[var(--issm-muted)]">
                      {lead.creation_method_label}
                    </span>
                  ) : null}
                </span>
              </td>
              <td className="hidden max-w-[8rem] truncate text-[11px] xl:table-cell" title={addedBy}>
                {addedBy}
              </td>
              <td className="min-w-[9rem] whitespace-normal">
                <div className="flex items-start gap-1.5">
                  {lead.assigned_to_name ? (
                    <>
                      <span
                        className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--issm-bg)] text-[9px] font-bold text-[var(--issm-ink)]"
                        aria-hidden
                      >
                        {initials(lead.assigned_to_name)}
                      </span>
                      <span className="text-[11px] font-semibold leading-snug text-[var(--issm-ink)]">
                        {lead.assigned_to_name}
                      </span>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--issm-amber)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--issm-amber)]">
                      Unassigned
                    </span>
                  )}
                  {canAssignLeads && lead.status !== "CONVERTED" ? (
                    <button
                      type="button"
                      className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] text-[var(--issm-brand)] transition-colors hover:bg-[var(--issm-brand-soft)]"
                      onClick={() =>
                        onAssign({
                          leadId: lead.id,
                          leadLabel: `${name} · ${lead.lead_number}`,
                          currentOwnerId: lead.assigned_to_user_id,
                          currentOwnerName: lead.assigned_to_name,
                        })
                      }
                      title={lead.assigned_to_name ? "Reassign lead" : "Assign lead"}
                      aria-label={lead.assigned_to_name ? "Reassign lead" : "Assign lead"}
                    >
                      <Pencil className="h-3.5 w-3.5 fill-[var(--issm-brand)] stroke-[var(--issm-brand)]" aria-hidden />
                    </button>
                  ) : null}
                </div>
              </td>
              <td>
                <AdmissionsStatusBadge
                  domain="lead"
                  value={lead.status}
                  tone={toneForLeadStatus(lead.status)}
                />
              </td>
              <td className="hidden md:table-cell">
                {journey.href ? (
                  <Link
                    href={journey.href}
                    className="text-[11px] font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                    title="Open linked application"
                  >
                    {journey.label}
                  </Link>
                ) : (
                  <span className="text-[11px] text-[var(--issm-muted)]">{journey.label}</span>
                )}
              </td>
              <td>
                <span
                  className={
                    fu.tone === "danger"
                      ? "text-[11px] font-semibold text-[var(--issm-danger)]"
                      : fu.tone === "warning"
                        ? "text-[11px] font-semibold text-[var(--issm-amber)]"
                        : "text-[11px] text-[var(--issm-ink)]"
                  }
                >
                  {fu.label}
                </span>
              </td>
              <td className="hidden whitespace-nowrap text-[11px] xl:table-cell">
                {formatDateTime(lead.updated_at, timeZone)}
              </td>
              <td>
                <div className="flex flex-nowrap items-center gap-0.5">
                  <LeadListActionIcon
                    title="Open Lead Desk"
                    className={
                      deskOpen
                        ? "bg-[#2557a7]/10 text-[#2557a7]"
                        : "text-[#2557a7] hover:bg-[#2557a7]/10"
                    }
                    onClick={() => onOpenDesk(lead.id)}
                  >
                    <PanelRightOpen className="h-4 w-4" aria-hidden />
                  </LeadListActionIcon>
                  <LeadListContactActions
                    institutionId={institutionId}
                    leadId={lead.id}
                    mobile={lead.mobile}
                    email={lead.email}
                    leadLabel={`${name} · ${lead.lead_number}`}
                    leadStatus={lead.status}
                    onWhatsAppCompose={() => onWhatsAppCompose(lead)}
                    onEmailCompose={
                      onEmailCompose && canSendStudentRecordEmail
                        ? () => onEmailCompose(lead)
                        : undefined
                    }
                  />
                  {canAssignLeads && lead.status !== "CONVERTED" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="shrink-0 px-2 text-[#c93656] hover:bg-[#c93656]/10 hover:text-[#a82e48]"
                      onClick={() =>
                        onAssign({
                          leadId: lead.id,
                          leadLabel: `${name} · ${lead.lead_number}`,
                          currentOwnerId: lead.assigned_to_user_id,
                          currentOwnerName: lead.assigned_to_name,
                        })
                      }
                    >
                      {lead.assigned_to_user_id ? "Reassign" : "Assign"}
                    </Button>
                  ) : null}
                  <LeadRowMoreMenu
                    leadId={lead.id}
                    leadLabel={`${name} · ${lead.lead_number}`}
                    institutionId={institutionId}
                    status={lead.status}
                    canManageLeads={canManageLeads}
                    convertedApplicationId={lead.converted_application_id}
                    onArchived={onArchived}
                  />
                </div>
              </td>
            </>
          );
        }}
      />
      <span className="sr-only">
        Active sort {encodeLeadDeskSortParam(serverSort) ?? "created_at desc"}
      </span>

      {rangeLimitOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          role="presentation"
          onClick={() => setRangeLimitOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="lead-desk-select-limit-title"
            aria-describedby="lead-desk-select-limit-desc"
            className="w-full max-w-sm border border-[var(--issm-line)] bg-white p-4 shadow-md"
            style={{ borderRadius: 0 }}
            data-testid="lead-desk-select-limit-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <h2
              id="lead-desk-select-limit-title"
              className="m-0 text-[15px] font-semibold text-[var(--issm-ink)]"
            >
              Selection limit
            </h2>
            <p
              id="lead-desk-select-limit-desc"
              className="mt-2 mb-0 text-[13px] text-[var(--issm-ink)]"
            >
              This date range has only {rangeTotal.toLocaleString()} lead
              {rangeTotal === 1 ? "" : "s"}.
            </p>
            <div className="mt-4 flex justify-end">
              <Button
                type="button"
                size="sm"
                className="h-8 rounded-[2px] px-4 text-[12px] font-semibold"
                onClick={() => {
                  setRangeLimitOpen(false);
                  setSelectCountDraft(String(rangeTotal || ""));
                  setSelectCountError(null);
                  setSelectPanelOpen(true);
                }}
                data-testid="lead-desk-select-limit-ok"
              >
                OK
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
