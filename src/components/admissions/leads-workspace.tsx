"use client";

import { useMemo, useState, useTransition, type ComponentProps } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Filter,
  Inbox,
  Mail,
  MessageCircle,
  PanelRightOpen,
  Phone,
  Search,
  UserRound,
  Users,
} from "lucide-react";
import { DataTablePagination, TableHeaderFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForLeadStatus,
} from "@/components/admissions/ui";
import {
  AdmissionsLeadWorkspaceDrawer,
  type LeadWorkspaceDeskData,
} from "@/components/admissions/lead-workspace-drawer";
import { LeadRowMoreMenu } from "@/components/admissions/lead-row-more-menu";
import {
  LeadAssignDialog,
  type LeadAssignTarget,
} from "@/components/admissions/lead-assign-dialog";
import { NewLeadModal } from "@/components/admissions/new-lead-modal";
import { bulkDeleteLeadsAction } from "@/server/actions/admissions-leads";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import {
  ADMISSION_DATE_RANGE_PRESETS,
  ADMISSION_DATE_RANGE_PRESET_LABELS,
} from "@/lib/admissions/date-range-presets";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  admissionsTelHref,
  admissionsWhatsAppChatUrl,
} from "@/lib/admissions/phone-links";
import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";
import {
  formatLeadListSource,
  leadListJourney,
  type LeadListSourceExtras,
} from "@/lib/admissions/lead-list-presentation";
import { logLeadChannelInitiationAction } from "@/server/actions/admissions-leads";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_SOURCES,
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_LEAD_STATUSES,
  admissionLeadDisplayName,
  admissionLeadSourceLabel,
  type AdmissionApplicant,
  type AdmissionLead,
  type AdmissionLeadListItem,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

const BASE = "/admissions/leads";

type StaffOption = { id: string; full_name: string; email: string; role_code: string };
type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; label: string; programme_id?: string };

export type LeadQueueCounts = {
  ALL: number;
  MY: number;
  UNASSIGNED: number;
  NEEDS_FOLLOW_UP: number;
  OVERDUE: number;
  QUALIFIED: number;
  CONVERTED: number;
};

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


function logChannelInitiation(institutionId: string, leadId: string, channel: "WHATSAPP" | "EMAIL") {
  const formData = new FormData();
  formData.set("institutionId", institutionId);
  formData.set("leadId", leadId);
  formData.set("channel", channel);
  void logLeadChannelInitiationAction(formData);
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

export function AdmissionsLeadsWorkspace({
  leads,
  total,
  page,
  pageSize,
  filters,
  queueCounts,
  staffOptions,
  programmes,
  openOfferings,
  duplicateLeads,
  duplicateApplicants,
  institutionId,
  canManageLeads,
  canManageLeadOps = false,
  activeSources = [],
  sourceExtrasByLeadId = {},
  configured,
  loadError,
  roleLabel,
  initialMode = "list",
  deskData = null,
  deskId = "",
  deskLoadFailed = false,
  timeZone = null,
}: {
  leads: AdmissionLeadListItem[];
  total: number;
  page: number;
  pageSize: number;
  filters: {
    search: string;
    status: string;
    source: string;
    closingSource: string;
    assignedToUserId: string;
    programmeId: string;
    followUpDue: string;
    queue: string;
    journey: string;
    campaign: string;
    createdPreset: string;
    createdFrom: string;
    createdTo: string;
    activityPreset: string;
    activityFrom: string;
    activityTo: string;
    followUpPreset: string;
    followUpFrom: string;
    followUpTo: string;
  };
  queueCounts: LeadQueueCounts;
  staffOptions: StaffOption[];
  programmes: ProgrammeOption[];
  openOfferings: OfferingOption[];
  activeSources?: AdmissionLeadSourceOption[];
  sourceExtrasByLeadId?: Record<string, LeadListSourceExtras>;
  duplicateLeads: Array<
    Pick<
      AdmissionLead,
      | "id"
      | "lead_number"
      | "first_name"
      | "middle_name"
      | "last_name"
      | "email"
      | "mobile"
      | "status"
    >
  >;
  duplicateApplicants: AdmissionApplicant[];
  institutionId: string;
  canManageLeads: boolean;
  canManageLeadOps?: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
  initialMode?: "list" | "create";
  deskData?: LeadWorkspaceDeskData | null;
  deskId?: string;
  deskLoadFailed?: boolean;
  /** Institution IANA zone. Omitted values display in UTC, never the browser zone. */
  timeZone?: string | null;
}) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(initialMode === "create");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<LeadAssignTarget | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [dupPending, startDup] = useTransition();
  const [bulkDeletePending, startBulkDelete] = useTransition();
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);

  const canSelectLeads = canManageLeads || Boolean(canManageLeadOps);
  const bulkSelectableLeads = useMemo(
    () => leads.filter((lead) => lead.status !== "CONVERTED"),
    [leads],
  );

  function hrefFor(next: Partial<typeof filters> & { page?: number; draftMobile?: string; draftEmail?: string; create?: boolean }) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    if (merged.search) params.set("search", merged.search);
    if (merged.status && merged.status !== "ALL") params.set("status", merged.status);
    if (merged.source && merged.source !== "ALL") params.set("source", merged.source);
    if (merged.closingSource && merged.closingSource !== "ALL") {
      params.set("closingSource", merged.closingSource);
    }
    if (merged.assignedToUserId) params.set("assignedToUserId", merged.assignedToUserId);
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.followUpDue && merged.followUpDue !== "ALL") {
      params.set("followUpDue", merged.followUpDue);
    }
    if (merged.queue && merged.queue !== "ALL") params.set("queue", merged.queue);
    if (merged.journey && merged.journey !== "ALL") params.set("journey", merged.journey);
    if (merged.campaign) params.set("campaign", merged.campaign);
    if (merged.createdPreset && merged.createdPreset !== "ALL") {
      params.set("createdPreset", merged.createdPreset);
    }
    if (merged.createdFrom) params.set("createdFrom", merged.createdFrom);
    if (merged.createdTo) params.set("createdTo", merged.createdTo);
    if (merged.activityPreset && merged.activityPreset !== "ALL") {
      params.set("activityPreset", merged.activityPreset);
    }
    if (merged.activityFrom) params.set("activityFrom", merged.activityFrom);
    if (merged.activityTo) params.set("activityTo", merged.activityTo);
    if (merged.followUpPreset && merged.followUpPreset !== "ALL") {
      params.set("followUpPreset", merged.followUpPreset);
    }
    if (merged.followUpFrom) params.set("followUpFrom", merged.followUpFrom);
    if (merged.followUpTo) params.set("followUpTo", merged.followUpTo);
    if (next.draftMobile) params.set("draftMobile", next.draftMobile);
    if (next.draftEmail) params.set("draftEmail", next.draftEmail);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    if (next.create || createOpen) params.set("create", "1");
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  function openDesk(leadId: string) {
    const base = hrefFor({});
    const joiner = base.includes("?") ? "&" : "?";
    router.push(`${base}${joiner}desk=${leadId}`);
  }

  function toggleLead(leadId: string) {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelectedLeadIds((prev) =>
      prev.size === bulkSelectableLeads.length
        ? new Set()
        : new Set(bulkSelectableLeads.map((lead) => lead.id)),
    );
  }

  function handleBulkDelete() {
    const ids = Array.from(selectedLeadIds);
    if (ids.length === 0) return;
    const confirmed = window.confirm(
      `Archive ${ids.length} selected lead${ids.length === 1 ? "" : "s"}?\n\nThey will be removed from active Admissions views. A Super Admin can restore them later.`,
    );
    if (!confirmed) return;
    setBulkDeleteError(null);
    startBulkDelete(async () => {
      const formData = new FormData();
      formData.set("institutionId", institutionId);
      formData.set("leadIds", ids.join(","));
      formData.set("reason", "NO_LONGER_REQUIRED");
      const result = await bulkDeleteLeadsAction(formData);
      if (!result.ok) {
        setBulkDeleteError(result.message);
        return;
      }
      setSelectedLeadIds(new Set());
      router.refresh();
    });
  }

  const quickQueues = [
    { key: "ALL", label: "All" },
    { key: "MY", label: "My Leads" },
    { key: "UNASSIGNED", label: "Unassigned" },
    { key: "NEEDS_FOLLOW_UP", label: "Follow-up" },
    { key: "OVERDUE", label: "Overdue" },
    { key: "QUALIFIED", label: "Qualified" },
    { key: "CONVERTED", label: "Converted" },
  ] as const;

  const summaryCards = [
    {
      key: "ALL",
      label: "Total Leads",
      count: queueCounts.ALL,
      hint: "All enquiries",
      icon: Inbox,
      tone: "default" as const,
    },
    {
      key: "MY",
      label: "My Leads",
      count: queueCounts.MY,
      hint: "Assigned to you",
      icon: UserRound,
      tone: "brand" as const,
    },
    {
      key: "UNASSIGNED",
      label: "Unassigned",
      count: queueCounts.UNASSIGNED,
      hint: "Needs assignment",
      icon: Users,
      tone: "warning" as const,
    },
    {
      key: "NEEDS_FOLLOW_UP",
      label: "Needs Follow-up",
      count: queueCounts.NEEDS_FOLLOW_UP,
      hint: "Due today",
      icon: Clock3,
      tone: "info" as const,
    },
    {
      key: "OVERDUE",
      label: "Overdue",
      count: queueCounts.OVERDUE,
      hint: "Follow-up required",
      icon: AlertTriangle,
      tone: "danger" as const,
    },
    {
      key: "CONVERTED",
      label: "Converted",
      count: queueCounts.CONVERTED,
      hint: "Applications created",
      icon: CheckCircle2,
      tone: "success" as const,
    },
  ];

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<typeof filters> }> = [];
    if (filters.status && filters.status !== "ALL") {
      chips.push({
        key: "status",
        label: `Status: ${ADMISSION_LEAD_STATUS_LABELS[filters.status as keyof typeof ADMISSION_LEAD_STATUS_LABELS] ?? filters.status}`,
        clear: { status: "ALL" },
      });
    }
    if (filters.source && filters.source !== "ALL") {
      chips.push({
        key: "source",
        label: `Source: ${admissionLeadSourceLabel(filters.source)}`,
        clear: { source: "ALL" },
      });
    }
    if (filters.closingSource && filters.closingSource !== "ALL") {
      chips.push({
        key: "closingSource",
        label: `Closing: ${admissionLeadSourceLabel(filters.closingSource)}`,
        clear: { closingSource: "ALL" },
      });
    }
    if (filters.journey && filters.journey !== "ALL") {
      chips.push({
        key: "journey",
        label: `Journey: ${filters.journey === "HAS_APPLICATION" ? "Application" : "Not Applied"}`,
        clear: { journey: "ALL" },
      });
    }
    if (filters.createdPreset && filters.createdPreset !== "ALL") {
      chips.push({
        key: "createdPreset",
        label: `Created: ${ADMISSION_DATE_RANGE_PRESET_LABELS[filters.createdPreset as keyof typeof ADMISSION_DATE_RANGE_PRESET_LABELS] ?? filters.createdPreset}`,
        clear: { createdPreset: "ALL", createdFrom: "", createdTo: "" },
      });
    }
    if (filters.activityPreset && filters.activityPreset !== "ALL") {
      chips.push({
        key: "activityPreset",
        label: `Last activity: ${ADMISSION_DATE_RANGE_PRESET_LABELS[filters.activityPreset as keyof typeof ADMISSION_DATE_RANGE_PRESET_LABELS] ?? filters.activityPreset}`,
        clear: { activityPreset: "ALL", activityFrom: "", activityTo: "" },
      });
    }
    if (filters.followUpPreset && filters.followUpPreset !== "ALL") {
      chips.push({
        key: "followUpPreset",
        label: `Next follow-up: ${ADMISSION_DATE_RANGE_PRESET_LABELS[filters.followUpPreset as keyof typeof ADMISSION_DATE_RANGE_PRESET_LABELS] ?? filters.followUpPreset}`,
        clear: { followUpPreset: "ALL", followUpFrom: "", followUpTo: "" },
      });
    }
    if (filters.campaign) {
      chips.push({
        key: "campaign",
        label: `Campaign: ${filters.campaign}`,
        clear: { campaign: "" },
      });
    }
    if (filters.programmeId) {
      const programme = programmes.find((p) => p.id === filters.programmeId);
      chips.push({
        key: "programmeId",
        label: `Programme: ${programme?.code ?? "Selected"}`,
        clear: { programmeId: "" },
      });
    }
    if (filters.assignedToUserId) {
      const staff = staffOptions.find((s) => s.id === filters.assignedToUserId);
      chips.push({
        key: "assignedToUserId",
        label: `Owner: ${staff?.full_name ?? "Selected"}`,
        clear: { assignedToUserId: "" },
      });
    }
    if (filters.followUpDue && filters.followUpDue !== "ALL") {
      chips.push({
        key: "followUpDue",
        label: `Follow-up: ${filters.followUpDue}`,
        clear: { followUpDue: "ALL" },
      });
    }
    return chips;
  }, [filters, programmes, staffOptions]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const leadSourceFilterOptions = useMemo(
    () =>
      (activeSources.length > 0
        ? activeSources.map((source) => ({
            code: source.code,
            name: source.name,
          }))
        : ADMISSION_LEAD_SOURCES.map((code) => ({
            code,
            name: ADMISSION_LEAD_SOURCE_LABELS[code],
          }))
      ).map((row) => ({ value: row.code, label: row.name })),
    [activeSources],
  );

  const toneBorder: Record<string, string> = {
    default: "border-l-[var(--issm-navy)]",
    brand: "border-l-[var(--issm-brand)]",
    success: "border-l-[var(--issm-green)]",
    warning: "border-l-[var(--issm-amber)]",
    danger: "border-l-[var(--issm-danger)]",
    info: "border-l-[var(--issm-blue)]",
  };

  function closeCreateModal() {
    setCreateOpen(false);
    // Only strip create/draft params when present. Defer + re-read the live URL so a
    // later queue Link navigation is not overwritten by a stale replace.
    if (typeof window === "undefined") return;
    window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (
        !url.searchParams.has("create") &&
        !url.searchParams.has("draftMobile") &&
        !url.searchParams.has("draftEmail")
      ) {
        return;
      }
      url.searchParams.delete("create");
      url.searchParams.delete("draftMobile");
      url.searchParams.delete("draftEmail");
      const qs = url.searchParams.toString();
      router.replace(qs ? `${url.pathname}?${qs}` : url.pathname);
    }, 0);
  }

  return (
    <div className="max-w-full min-w-0 space-y-4 overflow-x-hidden">
      <AdmissionsPageHeader
        title="Lead Command Desk"
        description="Manage enquiries, ownership, follow-ups and conversions."
        leading={<AdmissionsBackButton />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManageLeadOps ? (
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/imports">Import</Link>
              </Button>
            ) : null}
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/work">My Work</Link>
            </Button>
            {canManageLeads ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  // Local state only — avoid router.replace(?create=1) racing Escape / filter clicks.
                  setCreateOpen(true);
                }}
              >
                + New Lead
              </Button>
            ) : null}
          </div>
        }
        meta={
          <Link
            href="/admissions/calls"
            className="text-[11px] font-semibold text-[var(--issm-brand-dark)] no-underline hover:underline"
          >
            Calls / Activities
          </Link>
        }
      />

      {deskId && deskLoadFailed ? (
        <AdmissionsErrorState
          title="Lead workspace could not be opened"
          description="The selected lead desk failed to load. Retry, or open the full lead page."
          className="mb-3"
          action={
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  openDesk(deskId);
                  router.refresh();
                }}
              >
                Retry desk
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={`/admissions/leads/${deskId}`}>Open full lead</Link>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link href={hrefFor({})}>Dismiss</Link>
              </Button>
            </>
          }
        />
      ) : null}
      <AdmissionsLeadWorkspaceDrawer data={deskData} onClosePath={hrefFor({})} timeZone={timeZone} />

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before managing leads."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load leads"
          description="Leads could not be loaded. Check your connection and try again."
          onRetry={() => router.refresh()}
          retryLabel="Retry"
        />
      ) : null}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          const active = filters.queue === card.key;
          return (
            <Link
              key={card.key}
              href={hrefFor({ queue: card.key, page: 1 })}
              className={
                active
                  ? `block rounded-lg border border-[var(--issm-brand)]/40 border-l-4 bg-[var(--issm-brand-soft)] px-3 py-3 no-underline ${toneBorder[card.tone]}`
                  : `block rounded-lg border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] px-3 py-3 no-underline transition hover:border-[var(--issm-brand)]/35 ${toneBorder[card.tone]}`
              }
            >
              <div className="flex items-start justify-between gap-2">
                <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  {card.label}
                </p>
                <Icon className="h-3.5 w-3.5 text-[var(--issm-muted)]" aria-hidden />
              </div>
              <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[var(--issm-ink)]">
                {card.count}
              </p>
              <p className="m-0 mt-1 flex items-center justify-between text-[11px] text-[var(--issm-muted)]">
                <span>{card.hint}</span>
                <span aria-hidden>→</span>
              </p>
            </Link>
          );
        })}
      </div>

      <div className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3">
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            router.push(
              hrefFor({
                search: String(formData.get("search") ?? ""),
                page: 1,
              }),
            );
          }}
        >
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]"
              aria-hidden
            />
            <Input
              id="search"
              name="search"
              defaultValue={filters.search}
              placeholder="Search name, mobile, lead ID…"
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm">
              Search
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filtersOpen ? "default" : "outline"}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Filters
              {activeFilterChips.length > 0 ? ` (${activeFilterChips.length})` : ""}
            </Button>
          </div>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {quickQueues.map((queue) => (
            <Button
              key={queue.key}
              asChild
              size="sm"
              variant={filters.queue === queue.key ? "default" : "outline"}
            >
              <Link href={hrefFor({ queue: queue.key, page: 1 })}>{queue.label}</Link>
            </Button>
          ))}
        </div>

        {activeFilterChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeFilterChips.map((chip) => (
              <Link
                key={chip.key}
                href={hrefFor({ ...chip.clear, page: 1 })}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[var(--issm-line)] bg-[var(--issm-bg)] px-2.5 text-[11px] font-semibold text-[var(--issm-ink)] no-underline"
              >
                {chip.label}
                <span aria-hidden>×</span>
              </Link>
            ))}
            <Button asChild size="sm" variant="ghost">
              <Link href={BASE}>Clear all</Link>
            </Button>
          </div>
        ) : null}

        {filtersOpen ? (
          <form
            className="grid gap-3 border-t border-[var(--issm-line)] pt-3 md:grid-cols-2 lg:grid-cols-3"
            onSubmit={(event) => {
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              setFiltersOpen(false);
              router.push(
                hrefFor({
                  status: String(formData.get("status") ?? "ALL"),
                  source: String(formData.get("source") ?? "ALL"),
                  closingSource: String(formData.get("closingSource") ?? "ALL"),
                  assignedToUserId: String(formData.get("assignedToUserId") ?? ""),
                  programmeId: String(formData.get("programmeId") ?? ""),
                  followUpDue: String(formData.get("followUpDue") ?? "ALL"),
                  journey: String(formData.get("journey") ?? "ALL"),
                  campaign: String(formData.get("campaign") ?? ""),
                  createdPreset: String(formData.get("createdPreset") ?? "ALL"),
                  createdFrom: String(formData.get("createdFrom") ?? ""),
                  createdTo: String(formData.get("createdTo") ?? ""),
                  activityPreset: String(formData.get("activityPreset") ?? "ALL"),
                  activityFrom: String(formData.get("activityFrom") ?? ""),
                  activityTo: String(formData.get("activityTo") ?? ""),
                  followUpPreset: String(formData.get("followUpPreset") ?? "ALL"),
                  followUpFrom: String(formData.get("followUpFrom") ?? ""),
                  followUpTo: String(formData.get("followUpTo") ?? ""),
                  page: 1,
                }),
              );
            }}
          >
            <AdmissionsField id="status" label="Status">
              <select
                id="status"
                name="status"
                defaultValue={filters.status}
                className={admissionsControlClassName}
              >
                <option value="ALL">All</option>
                {ADMISSION_LEAD_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {ADMISSION_LEAD_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="source" label="Primary Source">
              <select
                id="source"
                name="source"
                defaultValue={filters.source}
                className={admissionsControlClassName}
              >
                <option value="ALL">All</option>
                {(activeSources.length > 0
                  ? activeSources.map((source) => ({
                      code: source.code,
                      name: source.name,
                    }))
                  : ADMISSION_LEAD_SOURCES.map((code) => ({
                      code,
                      name: ADMISSION_LEAD_SOURCE_LABELS[code],
                    }))
                ).map((source) => (
                  <option key={source.code} value={source.code}>
                    {source.name}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="closingSource" label="Closing Source">
              <select
                id="closingSource"
                name="closingSource"
                defaultValue={filters.closingSource}
                className={admissionsControlClassName}
              >
                <option value="ALL">All</option>
                {activeSources.map((source) => (
                  <option key={source.id} value={source.code}>
                    {source.name}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="journey" label="Journey">
              <select
                id="journey"
                name="journey"
                defaultValue={filters.journey}
                className={admissionsControlClassName}
              >
                <option value="ALL">All</option>
                <option value="NOT_APPLIED">Not Applied</option>
                <option value="HAS_APPLICATION">Has Application</option>
              </select>
            </AdmissionsField>
            <AdmissionsField id="createdPreset" label="Created Date">
              <select
                id="createdPreset"
                name="createdPreset"
                defaultValue={filters.createdPreset}
                className={admissionsControlClassName}
              >
                {ADMISSION_DATE_RANGE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {ADMISSION_DATE_RANGE_PRESET_LABELS[preset]}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="createdFrom" label="Created From">
              <Input
                id="createdFrom"
                name="createdFrom"
                type="date"
                defaultValue={filters.createdFrom}
                className={admissionsControlClassName}
              />
            </AdmissionsField>
            <AdmissionsField id="createdTo" label="Created To">
              <Input
                id="createdTo"
                name="createdTo"
                type="date"
                defaultValue={filters.createdTo}
                className={admissionsControlClassName}
              />
            </AdmissionsField>
            <AdmissionsField id="activityPreset" label="Last Activity Date">
              <select
                id="activityPreset"
                name="activityPreset"
                defaultValue={filters.activityPreset}
                className={admissionsControlClassName}
              >
                {ADMISSION_DATE_RANGE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {ADMISSION_DATE_RANGE_PRESET_LABELS[preset]}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="followUpPreset" label="Next Follow-up Date">
              <select
                id="followUpPreset"
                name="followUpPreset"
                defaultValue={filters.followUpPreset}
                className={admissionsControlClassName}
              >
                {ADMISSION_DATE_RANGE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {ADMISSION_DATE_RANGE_PRESET_LABELS[preset]}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="campaign" label="Campaign / Form">
              <Input
                id="campaign"
                name="campaign"
                defaultValue={filters.campaign}
                placeholder="Campaign or form reference"
                className={admissionsControlClassName}
              />
            </AdmissionsField>
            <AdmissionsField id="assignedToUserId" label="Assigned Staff">
              <select
                id="assignedToUserId"
                name="assignedToUserId"
                defaultValue={filters.assignedToUserId}
                className={admissionsControlClassName}
              >
                <option value="">All</option>
                {staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.full_name}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="programmeId" label="Programme">
              <select
                id="programmeId"
                name="programmeId"
                defaultValue={filters.programmeId}
                className={admissionsControlClassName}
              >
                <option value="">All</option>
                {programmes.map((programme) => (
                  <option key={programme.id} value={programme.id}>
                    {programme.code} — {programme.name}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="followUpDue" label="Follow-up Due">
              <select
                id="followUpDue"
                name="followUpDue"
                defaultValue={filters.followUpDue}
                className={admissionsControlClassName}
              >
                <option value="ALL">All</option>
                <option value="OVERDUE">Overdue</option>
                <option value="TODAY">Today</option>
                <option value="UPCOMING">Upcoming</option>
              </select>
            </AdmissionsField>
            <div className="flex items-end gap-2 md:col-span-2 lg:col-span-3">
              <Button type="submit" size="sm">
                Apply filters
              </Button>
              <Button asChild type="button" size="sm" variant="outline">
                <Link href={BASE}>Reset</Link>
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      {canSelectLeads && selectedLeadIds.size > 0 ? (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--issm-brand)]/30 bg-[var(--issm-surface)] px-3 py-2.5 shadow-lg">
          <div>
            <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
              {selectedLeadIds.size} lead{selectedLeadIds.size === 1 ? "" : "s"} selected
            </p>
            {bulkDeleteError ? (
              <p className="m-0 mt-1 text-[11px] text-red-700" role="alert">
                {bulkDeleteError}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {canManageLeadOps ? (
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  setAssignTarget({ mode: "bulk", leadIds: Array.from(selectedLeadIds) })
                }
              >
                Assign
              </Button>
            ) : null}
            {canManageLeads ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-red-300 text-red-700 hover:bg-red-50"
                disabled={bulkDeletePending}
                onClick={handleBulkDelete}
                aria-label="Archive selected leads"
              >
                {bulkDeletePending ? "Archiving…" : "Archive"}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSelectedLeadIds(new Set())}
            >
              Clear Selection
            </Button>
          </div>
        </div>
      ) : null}

      <AdmissionsSectionCard
        title="Leads"
        description={`${total} record${total === 1 ? "" : "s"} · page ${page} of ${totalPages} · ${roleLabel}`}
      >
        {leads.length === 0 ? (
          <AdmissionsEmptyState
            title="No leads match these filters"
            description="Adjust filters or create a new lead to get started."
            action={
              canManageLeads ? (
                <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
                  New lead
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Desktop / tablet table */}
            <div className="hidden md:block">
              <AdmissionsDataTable stickyHeader>
                <thead>
                  <tr>
                    {canSelectLeads ? (
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Select all leads"
                          checked={
                            bulkSelectableLeads.length > 0 &&
                            selectedLeadIds.size === bulkSelectableLeads.length
                          }
                          onChange={toggleSelectAll}
                        />
                      </th>
                    ) : null}
                    <th>Lead</th>
                    <th>Contact</th>
                    <th className="hidden lg:table-cell">Programme</th>
                    <th className="hidden lg:table-cell">
                      <TableHeaderFilter
                        label="Source"
                        value={filters.source}
                        options={leadSourceFilterOptions}
                        onChange={(value) => {
                          router.push(hrefFor({ source: value, page: 1 }));
                        }}
                      />
                    </th>
                    <th>Owner</th>
                    <th>
                      <TableHeaderFilter
                        label="Status"
                        value={filters.status}
                        options={ADMISSION_LEAD_STATUSES.map((status) => ({
                          value: status,
                          label: ADMISSION_LEAD_STATUS_LABELS[status],
                        }))}
                        onChange={(value) => {
                          router.push(hrefFor({ status: value, page: 1 }));
                        }}
                      />
                    </th>
                    <th className="hidden md:table-cell">Journey</th>
                    <th>Next Follow-up</th>
                    <th className="hidden xl:table-cell">Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((lead) => {
                    const deskOpen = deskId === lead.id;
                    const fu = followUpLabel(lead.next_follow_up_at, timeZone);
                    const wa = admissionsWhatsAppChatUrl(lead.mobile);
                    const tel = admissionsTelHref(lead.mobile);
                    const name = admissionLeadDisplayName(lead);
                    const journey = leadListJourney(lead);
                    const sourceView = formatLeadListSource(
                      admissionLeadSourceLabel(lead.source),
                      sourceExtrasByLeadId[lead.id],
                    );
                    const hasEmail = Boolean(lead.email?.trim());
                    return (
                      <tr key={lead.id} data-selected={deskOpen ? "true" : undefined}>
                        {canSelectLeads ? (
                          <td>
                            {lead.status !== "CONVERTED" ? (
                              <input
                                type="checkbox"
                                aria-label={`Select lead ${lead.lead_number}`}
                                checked={selectedLeadIds.has(lead.id)}
                                onChange={() => toggleLead(lead.id)}
                              />
                            ) : null}
                          </td>
                        ) : null}
                        <td>
                          <button type="button" className="flex items-start gap-2 text-left" onClick={() => openDesk(lead.id)}>
                            <span
                              className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--issm-navy)] text-[10px] font-bold text-white"
                              aria-hidden
                            >
                              {initials(name)}
                            </span>
                            <span>
                              <span className="block max-w-[12rem] truncate font-semibold text-[var(--issm-ink)]">
                                {name}
                              </span>
                              <span className="block font-mono text-[10px] text-[var(--issm-muted)]">
                                {lead.lead_number}
                              </span>
                            </span>
                          </button>
                        </td>
                        <td>
                          <div className="space-y-0.5">
                            <span className="block text-[11px] text-[var(--issm-ink)]">{lead.mobile}</span>
                            {hasEmail ? (
                              <span className="block max-w-[10rem] truncate text-[10px] text-[var(--issm-muted)]">
                                {lead.email}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="hidden max-w-[7rem] truncate text-[11px] lg:table-cell">
                          {lead.programme_code ?? "—"}
                        </td>
                        <td className="hidden max-w-[8rem] text-[11px] lg:table-cell" title={sourceView.title}>
                          <span className="inline-flex max-w-full items-center gap-1">
                            <span className="truncate font-medium text-[var(--issm-ink)]">{sourceView.primary}</span>
                            {sourceView.badge ? (
                              <span className="shrink-0 rounded bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--issm-muted)]">
                                {sourceView.badge}
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td>
                          {canManageLeadOps && lead.status !== "CONVERTED" ? (
                            <button
                              type="button"
                              className="flex max-w-[9rem] items-center gap-1.5 text-left"
                              onClick={() =>
                                setAssignTarget({
                                  mode: "single",
                                  leadId: lead.id,
                                  leadLabel: `${name} · ${lead.lead_number}`,
                                  currentOwnerId: lead.assigned_to_user_id,
                                  currentOwnerName: lead.assigned_to_name,
                                })
                              }
                              title={lead.assigned_to_name ? "Reassign lead" : "Assign lead"}
                            >
                              {lead.assigned_to_name ? (
                                <>
                                  <span
                                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--issm-bg)] text-[9px] font-bold text-[var(--issm-ink)]"
                                    aria-hidden
                                  >
                                    {initials(lead.assigned_to_name)}
                                  </span>
                                  <span className="truncate text-[11px] font-semibold text-[var(--issm-ink)]">
                                    {lead.assigned_to_name}
                                  </span>
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--issm-amber)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--issm-amber)]">
                                  Unassigned
                                </span>
                              )}
                            </button>
                          ) : lead.assigned_to_name ? (
                            <span className="text-[11px]">{lead.assigned_to_name}</span>
                          ) : (
                            <span className="text-[11px] font-semibold text-[var(--issm-amber)]">
                              Unassigned
                            </span>
                          )}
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
                              className={deskOpen ? "bg-[var(--issm-navy)]/10 text-[var(--issm-navy)]" : undefined}
                              onClick={() => openDesk(lead.id)}
                            >
                              <PanelRightOpen className="h-3.5 w-3.5" aria-hidden />
                            </LeadListActionIcon>
                            {wa ? (
                              <Button asChild size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8" title="Open WhatsApp">
                                <a
                                  href={wa}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={() => logChannelInitiation(institutionId, lead.id, "WHATSAPP")}
                                >
                                  <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                                  <span className="sr-only">Open WhatsApp</span>
                                </a>
                              </Button>
                            ) : (
                              <LeadListActionIcon title="WhatsApp unavailable — invalid mobile" disabled>
                                <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                              </LeadListActionIcon>
                            )}
                            {tel ? (
                              <Button asChild size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8" title="Call (opens dialer)">
                                <a href={tel}>
                                  <Phone className="h-3.5 w-3.5" aria-hidden />
                                  <span className="sr-only">Call</span>
                                </a>
                              </Button>
                            ) : (
                              <LeadListActionIcon title="Call unavailable — invalid mobile" disabled>
                                <Phone className="h-3.5 w-3.5" aria-hidden />
                              </LeadListActionIcon>
                            )}
                            {hasEmail ? (
                              <Button asChild size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8" title="Email">
                                <a
                                  href={`mailto:${lead.email}`}
                                  onClick={() => logChannelInitiation(institutionId, lead.id, "EMAIL")}
                                >
                                  <Mail className="h-3.5 w-3.5" aria-hidden />
                                  <span className="sr-only">Email</span>
                                </a>
                              </Button>
                            ) : (
                              <LeadListActionIcon title="No email on lead" disabled>
                                <Mail className="h-3.5 w-3.5" aria-hidden />
                              </LeadListActionIcon>
                            )}
                            {canManageLeadOps && lead.status !== "CONVERTED" ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="shrink-0 px-2"
                                onClick={() =>
                                  setAssignTarget({
                                    mode: "single",
                                    leadId: lead.id,
                                    leadLabel: `${name} · ${lead.lead_number}`,
                                    currentOwnerId: lead.assigned_to_user_id,
                                    currentOwnerName: lead.assigned_to_name,
                                  })
                                }
                              >
                                Assign
                              </Button>
                            ) : null}
                            <LeadRowMoreMenu
                              leadId={lead.id}
                              leadLabel={`${name} · ${lead.lead_number}`}
                              institutionId={institutionId}
                              status={lead.status}
                              canManageLeads={canManageLeads}
                              convertedApplicationId={lead.converted_application_id}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </AdmissionsDataTable>
            </div>

            {/* Mobile cards */}
            <div className="space-y-3 md:hidden">
              {leads.map((lead) => {
                const name = admissionLeadDisplayName(lead);
                const fu = followUpLabel(lead.next_follow_up_at, timeZone);
                const wa = admissionsWhatsAppChatUrl(lead.mobile);
                const tel = admissionsTelHref(lead.mobile);
                const journey = leadListJourney(lead);
                const sourceView = formatLeadListSource(
                  admissionLeadSourceLabel(lead.source),
                  sourceExtrasByLeadId[lead.id],
                );
                const hasEmail = Boolean(lead.email?.trim());
                return (
                  <article
                    key={lead.id}
                    className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        {canSelectLeads && lead.status !== "CONVERTED" ? (
                          <input
                            type="checkbox"
                            className="mt-1"
                            aria-label={`Select lead ${lead.lead_number}`}
                            checked={selectedLeadIds.has(lead.id)}
                            onChange={() => toggleLead(lead.id)}
                          />
                        ) : null}
                        <div className="min-w-0">
                          <p className="m-0 truncate font-semibold text-[var(--issm-ink)]">{name}</p>
                          <p className="m-0 font-mono text-[10px] text-[var(--issm-muted)]">
                            {lead.lead_number}
                            {lead.programme_code ? ` · ${lead.programme_code}` : ""}
                          </p>
                        </div>
                      </div>
                      <AdmissionsStatusBadge
                        domain="lead"
                        value={lead.status}
                        tone={toneForLeadStatus(lead.status)}
                      />
                    </div>
                    <dl className="mt-3 grid gap-2 text-sm">
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Contact
                        </dt>
                        <dd className="m-0">
                          <span className="block">{lead.mobile}</span>
                          {hasEmail ? (
                            <span className="block text-[11px] text-[var(--issm-muted)]">{lead.email}</span>
                          ) : null}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Source
                        </dt>
                        <dd className="m-0" title={sourceView.title}>
                          {sourceView.primary}
                          {sourceView.badge ? ` ${sourceView.badge}` : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Journey
                        </dt>
                        <dd className="m-0">
                          {journey.href ? (
                            <Link
                              href={journey.href}
                              className="font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                            >
                              {journey.label}
                            </Link>
                          ) : (
                            journey.label
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Owner
                        </dt>
                        <dd className="m-0">
                          {lead.assigned_to_name ?? (
                            <span className="font-semibold text-[var(--issm-amber)]">Unassigned</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                          Next follow-up
                        </dt>
                        <dd
                          className={
                            fu.tone === "danger"
                              ? "m-0 font-semibold text-[var(--issm-danger)]"
                              : "m-0"
                          }
                        >
                          {fu.label}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-3 flex flex-wrap items-center gap-1">
                      <LeadListActionIcon title="Open Lead Desk" onClick={() => openDesk(lead.id)}>
                        <PanelRightOpen className="h-3.5 w-3.5" aria-hidden />
                      </LeadListActionIcon>
                      {wa ? (
                        <Button asChild size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8" title="Open WhatsApp">
                          <a
                            href={wa}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => logChannelInitiation(institutionId, lead.id, "WHATSAPP")}
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                            <span className="sr-only">Open WhatsApp</span>
                          </a>
                        </Button>
                      ) : (
                        <LeadListActionIcon title="WhatsApp unavailable — invalid mobile" disabled>
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                        </LeadListActionIcon>
                      )}
                      {tel ? (
                        <Button asChild size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8" title="Call (opens dialer)">
                          <a href={tel}>
                            <Phone className="h-3.5 w-3.5" aria-hidden />
                            <span className="sr-only">Call</span>
                          </a>
                        </Button>
                      ) : (
                        <LeadListActionIcon title="Call unavailable — invalid mobile" disabled>
                          <Phone className="h-3.5 w-3.5" aria-hidden />
                        </LeadListActionIcon>
                      )}
                      {hasEmail ? (
                        <Button asChild size="sm" variant="ghost" className="h-11 w-11 shrink-0 px-0 min-[1025px]:h-8 min-[1025px]:w-8" title="Email">
                          <a
                            href={`mailto:${lead.email}`}
                            onClick={() => logChannelInitiation(institutionId, lead.id, "EMAIL")}
                          >
                            <Mail className="h-3.5 w-3.5" aria-hidden />
                            <span className="sr-only">Email</span>
                          </a>
                        </Button>
                      ) : (
                        <LeadListActionIcon title="No email on lead" disabled>
                          <Mail className="h-3.5 w-3.5" aria-hidden />
                        </LeadListActionIcon>
                      )}
                      {canManageLeadOps && lead.status !== "CONVERTED" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="shrink-0"
                          onClick={() =>
                            setAssignTarget({
                              mode: "single",
                              leadId: lead.id,
                              leadLabel: `${name} · ${lead.lead_number}`,
                              currentOwnerId: lead.assigned_to_user_id,
                              currentOwnerName: lead.assigned_to_name,
                            })
                          }
                        >
                          Assign
                        </Button>
                      ) : null}
                      <LeadRowMoreMenu
                        leadId={lead.id}
                        leadLabel={`${name} · ${lead.lead_number}`}
                        institutionId={institutionId}
                        status={lead.status}
                        canManageLeads={canManageLeads}
                        convertedApplicationId={lead.converted_application_id}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
        <DataTablePagination
          className="mt-4"
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          getPageHref={(nextPage) => hrefFor({ page: nextPage })}
          alwaysShow
        />
      </AdmissionsSectionCard>

      {canManageLeads ? (
        <NewLeadModal
          open={createOpen}
          onClose={closeCreateModal}
          institutionId={institutionId}
          canManageLeadOps={canManageLeadOps}
          staffOptions={staffOptions}
          programmes={programmes}
          openOfferings={openOfferings}
          activeSources={activeSources}
          duplicateLeads={duplicateLeads}
          duplicateApplicants={duplicateApplicants}
          checkingDuplicates={dupPending}
          onCheckDuplicates={(mobile, email) => {
            startDup(() => {
              router.push(hrefFor({ draftMobile: mobile, draftEmail: email, create: true }));
            });
          }}
        />
      ) : null}

      {canManageLeadOps ? (
        <LeadAssignDialog
          open={Boolean(assignTarget)}
          onClose={() => setAssignTarget(null)}
          target={assignTarget}
          staffOptions={staffOptions}
          institutionId={institutionId}
        />
      ) : null}
    </div>
  );
}
