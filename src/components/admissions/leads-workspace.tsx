"use client";

import { useEffect, useMemo, useState, useTransition, type ComponentProps } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Download,
  Inbox,
  PanelRightOpen,
  UserCheck,
  UserRound,
  Users,
} from "lucide-react";
import { DataTablePagination, TableHeaderFilter } from "@/components/data-table";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsFilterChips,
  AdmissionsFilterSearch,
  AdmissionsFilterTrigger,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  toneForLeadStatus,
} from "@/components/admissions/ui";
import {
  AdmissionsLeadWorkspaceDrawer,
  type LeadWorkspaceDeskData,
} from "@/components/admissions/lead-workspace-drawer";
import {
  AdmissionsLeadsFilterPanel,
  leadDeskDraftFromFilters,
  type LeadDeskFilterDraft,
} from "@/components/admissions/leads-filter-panel";
import { LeadListContactActions } from "@/components/admissions/lead-list-contact-actions";
import { LeadRowMoreMenu } from "@/components/admissions/lead-row-more-menu";
import {
  LeadAssignDialog,
  type LeadAssignTarget,
} from "@/components/admissions/lead-assign-dialog";
import { LeadCommunicationComposerShell } from "@/components/admissions/lead-communication-composer-shell";
import { NewLeadModal } from "@/components/admissions/new-lead-modal";
import { StudentEmailComposer } from "@/components/admissions/student-email-composer";
import {
  bulkDeleteLeadsAction,
  logLeadChannelInitiationAction,
} from "@/server/actions/admissions-leads";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import { ADMISSION_DATE_RANGE_PRESET_LABELS } from "@/lib/admissions/date-range-presets";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { isValidIanaTimeZone } from "@/lib/placement/institution-datetime";
import {
  LEAD_CREATION_METHOD_LABELS,
  type LeadCreationMethodCode,
} from "@/lib/admissions/lead-contribution-attribution";
import {
  formatLeadListSource,
  leadListJourney,
  type LeadListSourceExtras,
} from "@/lib/admissions/lead-list-presentation";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_SOURCES,
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_LEAD_STATUSES,
  admissionLeadDisplayName,
  admissionLeadSourceLabel,
  type AdmissionApplicant,
  type AdmissionLead,
  type AdmissionLeadAssignmentEvent,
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
  ASSIGNED?: number;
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
  queueCountsUnavailable = false,
  queueSummarySlot,
  staffOptions,
  programmes,
  openOfferings,
  duplicateLeads,
  duplicateApplicants,
  restrictedDuplicateCount = 0,
  institutionId,
  currentUserId,
  canManageLeads,
  canManageLeadOps = false,
  canAssignLeads = false,
  activeSources = [],
  sourceExtrasByLeadId = {},
  configured,
  loadError,
  secondaryError,
  roleLabel: _roleLabel,
  initialMode = "list",
  deskData = null,
  deskId = "",
  deskLoadFailed = false,
  timeZone = null,
  canSendStudentRecordEmail = false,
  canScheduleStudentRecordEmail = false,
  canWriteCustomEmailContent = false,
  institutionSenderLabel = "Institution admissions sender",
  whatsAppProviderConfigured: _whatsAppProviderConfigured = false,
  assignmentHistory = [],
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
    createdByUserId: string;
    vendor: string;
    creationMethod: string;
    importPreset: string;
    importFrom: string;
    importTo: string;
  };
  queueCounts?: LeadQueueCounts;
  /** True when KPI queries failed — show unavailable, never fake zeros. */
  queueCountsUnavailable?: boolean;
  /** Optional streamed/suspense queue summary slot. */
  queueSummarySlot?: React.ReactNode;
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
  /** Institution-wide matches the caller cannot open (no PII). */
  restrictedDuplicateCount?: number;
  institutionId: string;
  currentUserId?: string;
  canManageLeads: boolean;
  canManageLeadOps?: boolean;
  /** Assign / reassign ownership — Admin + GSA only (not Manager). */
  canAssignLeads?: boolean;
  configured: boolean;
  loadError?: string;
  /** Non-fatal filter/option failures — does not hide a successful lead list. */
  secondaryError?: string;
  roleLabel: string;
  initialMode?: "list" | "create";
  deskData?: LeadWorkspaceDeskData | null;
  deskId?: string;
  deskLoadFailed?: boolean;
  /** Institution IANA zone. Omitted values display in UTC, never the browser zone. */
  timeZone?: string | null;
  canSendStudentRecordEmail?: boolean;
  canScheduleStudentRecordEmail?: boolean;
  canWriteCustomEmailContent?: boolean;
  institutionSenderLabel?: string;
  whatsAppProviderConfigured?: boolean;
  assignmentHistory?: AdmissionLeadAssignmentEvent[];
}) {
  const router = useRouter();
  const { confirm } = useIssmConfirm();
  const [createOpen, setCreateOpen] = useState(initialMode === "create");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState(filters.search);
  const [composeLead, setComposeLead] = useState<AdmissionLeadListItem | null>(null);
  const [composeChannel, setComposeChannel] = useState<"whatsapp" | "email" | null>(null);
  const [emailComposerKey, setEmailComposerKey] = useState(0);
  const [isNavPending, startNav] = useTransition();

  function navPush(href: string) {
    startNav(() => {
      router.push(href);
    });
  }

  // Keep search input synchronized with external filter changes (e.g., reset, chip removal).
  useEffect(() => {
    const id = window.setTimeout(() => setSearchDraft(filters.search), 0);
    return () => window.clearTimeout(id);
  }, [filters.search]);

  // Debounce search input (~300ms) to trigger automated server-side search
  // without requiring an explicit Enter or submit click, canceling stale queries via startNav.
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === (filters.search ?? "").trim()) return;
    const timer = window.setTimeout(() => {
      navPush(hrefFor({ search: trimmed, page: 1 }));
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hrefFor/navPush read latest render scope
  }, [searchDraft, filters.search]);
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
  const hasActiveLeadFilters = Boolean(
    filters.search.trim() ||
      (filters.status && filters.status !== "ALL") ||
      (filters.source && filters.source !== "ALL") ||
      (filters.closingSource && filters.closingSource !== "ALL") ||
      filters.assignedToUserId ||
      filters.programmeId ||
      (filters.followUpDue && filters.followUpDue !== "ALL") ||
      (filters.queue && filters.queue !== "ALL" && filters.queue !== "MY") ||
      (filters.journey && filters.journey !== "ALL") ||
      filters.campaign ||
      (filters.createdPreset && filters.createdPreset !== "ALL") ||
      filters.createdFrom ||
      filters.createdTo ||
      (filters.activityPreset && filters.activityPreset !== "ALL") ||
      filters.activityFrom ||
      filters.activityTo ||
      (filters.followUpPreset && filters.followUpPreset !== "ALL") ||
      filters.followUpFrom ||
      filters.followUpTo ||
      filters.createdByUserId ||
      (filters.vendor && filters.vendor !== "ALL") ||
      (filters.creationMethod && filters.creationMethod !== "ALL") ||
      (filters.importPreset && filters.importPreset !== "ALL") ||
      filters.importFrom ||
      filters.importTo,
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
    if (merged.createdByUserId) params.set("createdByUserId", merged.createdByUserId);
    if (merged.vendor && merged.vendor !== "ALL") params.set("vendor", merged.vendor);
    if (merged.creationMethod && merged.creationMethod !== "ALL") {
      params.set("creationMethod", merged.creationMethod);
    }
    if (merged.importPreset && merged.importPreset !== "ALL") {
      params.set("importPreset", merged.importPreset);
    }
    if (merged.importFrom) params.set("importFrom", merged.importFrom);
    if (merged.importTo) params.set("importTo", merged.importTo);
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

  async function handleBulkDelete() {
    const ids = Array.from(selectedLeadIds);
    if (ids.length === 0) return;
    const confirmed = await confirm({
      action: "BULK_DELETE",
      title: `Archive ${ids.length} selected lead${ids.length === 1 ? "" : "s"}?`,
      message: "Are you sure you want to delete these selected records?",
      consequence:
        "They will be removed from active Admissions views. A Super Admin can restore them later.",
      confirmLabel: "Archive",
    });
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

  const quickQueues = useMemo(() => {
    const allLabel = canManageLeadOps ? "All" : "My Assigned Leads";
    const entries: Array<{ key: string; label: string }> = [
      { key: "ALL", label: allLabel },
    ];
    if (canManageLeadOps) {
      entries.push({ key: "UNASSIGNED", label: "Unassigned Leads" });
      entries.push({ key: "ASSIGNED", label: "Assigned Leads" });
    }
    entries.push({ key: "MY", label: "My Leads" });
    if (canManageLeadOps) {
      entries.push({ key: "HISTORY", label: "Assignment History" });
    }
    return entries;
  }, [canManageLeadOps]);

  const summaryCards = useMemo(() => {
    if (!queueCounts) return [];
    const cards: Array<{
      key: string;
      label: string;
      count: number;
      hint: string;
      icon: typeof Inbox;
      tone: "default" | "brand" | "warning" | "info" | "danger" | "success";
    }> = [
      {
        key: "ALL",
        label: canManageLeadOps ? "Total Leads" : "My Assigned Leads",
        count: queueCounts.ALL,
        hint: canManageLeadOps ? "All enquiries" : "Your portfolio",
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
    ];
    if (canManageLeadOps) {
      cards.push({
        key: "UNASSIGNED",
        label: "Unassigned",
        count: queueCounts.UNASSIGNED,
        hint: "Needs assignment",
        icon: Users,
        tone: "warning" as const,
      });
      cards.push({
        key: "ASSIGNED",
        label: "Assigned",
        count: queueCounts.ASSIGNED ?? 0,
        hint: "Assigned to staff",
        icon: UserCheck,
        tone: "info" as const,
      });
    }
    return [
      ...cards,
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
  }, [canManageLeadOps, queueCounts]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<typeof filters> }> = [];
    if (
      filters.queue &&
      filters.queue !== "ALL" &&
      filters.queue !== "MY" &&
      filters.queue !== "UNASSIGNED" &&
      filters.queue !== "ASSIGNED" &&
      filters.queue !== "HISTORY"
    ) {
      const queueLabels: Record<string, string> = {
        NEEDS_FOLLOW_UP: "Needs Follow-up",
        OVERDUE: "Overdue",
        QUALIFIED: "Qualified",
        CONVERTED: "Converted",
      };
      chips.push({
        key: "queue",
        label: queueLabels[filters.queue] ?? filters.queue,
        clear: { queue: "ALL" },
      });
    }
    if (filters.status && filters.status !== "ALL") {
      const statusParts = filters.status.split(",").map((value) => value.trim()).filter(Boolean);
      chips.push({
        key: "status",
        label:
          statusParts.length > 1
            ? `Status: ${statusParts.length} selected`
            : `Status: ${ADMISSION_LEAD_STATUS_LABELS[filters.status as keyof typeof ADMISSION_LEAD_STATUS_LABELS] ?? filters.status}`,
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
    if (canManageLeadOps && filters.createdByUserId) {
      const staff = staffOptions.find((s) => s.id === filters.createdByUserId);
      chips.push({
        key: "createdByUserId",
        label: `Added by: ${staff?.full_name ?? "Selected"}`,
        clear: { createdByUserId: "" },
      });
    }
    if (canManageLeadOps && filters.assignedToUserId) {
      const staff = staffOptions.find((s) => s.id === filters.assignedToUserId);
      chips.push({
        key: "assignedToUserId",
        label: `Assigned: ${staff?.full_name ?? "Selected"}`,
        clear: { assignedToUserId: "" },
      });
    }
    if (filters.vendor && filters.vendor !== "ALL") {
      chips.push({
        key: "vendor",
        label: `Vendor: ${admissionLeadSourceLabel(filters.vendor)}`,
        clear: { vendor: "ALL" },
      });
    }
    if (filters.creationMethod && filters.creationMethod !== "ALL") {
      const methodParts = filters.creationMethod
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      chips.push({
        key: "creationMethod",
        label:
          methodParts.length > 1
            ? `Method: ${methodParts.length} selected`
            : `Method: ${LEAD_CREATION_METHOD_LABELS[filters.creationMethod as LeadCreationMethodCode] ?? filters.creationMethod}`,
        clear: { creationMethod: "ALL" },
      });
    }
    if (filters.importPreset && filters.importPreset !== "ALL") {
      chips.push({
        key: "importPreset",
        label: `Import: ${ADMISSION_DATE_RANGE_PRESET_LABELS[filters.importPreset as keyof typeof ADMISSION_DATE_RANGE_PRESET_LABELS] ?? filters.importPreset}`,
        clear: { importPreset: "ALL", importFrom: "", importTo: "" },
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
  }, [canManageLeadOps, filters, programmes, staffOptions]);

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
      {/* Lead Command Desk — retained synonym for tests/docs; visible title is Lead Desk */}
      <span className="sr-only">Lead Command Desk</span>
      <AdmissionsPageHeader
        title="Lead Desk"
        leading={<AdmissionsBackButton />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManageLeadOps ? (
              <>
                <Button asChild size="sm" variant="outline">
                  <Link href="/admissions/leads/inactive">Inactive leads</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/admissions/imports">Import Leads</Link>
                </Button>
              </>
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
                Add Lead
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
          description={
            loadError.trim() ||
            "Leads could not be loaded. Check your connection and try again."
          }
          onRetry={() => {
            // Hard refresh the RSC payload so Retry never reuses a failed render.
            router.refresh();
          }}
          retryLabel="Retry"
        />
      ) : null}
      {!loadError && secondaryError ? (
        <AdmissionsErrorState
          title="Some lead filters could not be loaded"
          description={secondaryError}
          onRetry={() => router.refresh()}
          retryLabel="Retry"
        />
      ) : null}

      {queueSummarySlot ??
        (summaryCards.length > 0 ? (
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
                    {queueCountsUnavailable ? "—" : card.count}
                  </p>
                  <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
                    {queueCountsUnavailable ? "Counts unavailable — retry" : card.hint}
                  </p>
                </Link>
              );
            })}
          </div>
        ) : null)}

      <div className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3">
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            navPush(hrefFor({ search: searchDraft.trim(), page: 1 }));
          }}
        >
          <AdmissionsFilterSearch
            id="search"
            value={searchDraft}
            onChange={setSearchDraft}
            onClear={() => {
              setSearchDraft("");
              navPush(hrefFor({ search: "", page: 1 }));
            }}
            placeholder="Search name, mobile, lead ID…"
            aria-label="Search leads"
            className="min-w-0 flex-1"
          />
          <Button type="submit" size="sm" className="hidden shrink-0 sm:inline-flex">
            Search
          </Button>
          <AdmissionsFilterTrigger
            count={activeFilterChips.length}
            open={filtersOpen}
            onClick={() => setFiltersOpen(true)}
          />
        </form>

        <div
          className="inline-flex w-full min-w-0 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/60 p-0.5"
          role="tablist"
          aria-label="Quick lead filters"
        >
          {quickQueues.map((queue) => {
            const active = (filters.queue || "ALL") === queue.key;
            return (
              <Link
                key={queue.key}
                role="tab"
                aria-selected={active}
                href={hrefFor({ queue: queue.key, page: 1 })}
                className={cn(
                  "min-h-9 flex-1 rounded-md px-2 text-center text-xs font-semibold no-underline transition sm:px-3",
                  active
                    ? "bg-[var(--issm-navy)] text-white shadow-sm"
                    : "text-[var(--issm-muted)] hover:text-[var(--issm-ink)]",
                )}
              >
                <span className="inline-flex h-9 items-center justify-center">{queue.label}</span>
              </Link>
            );
          })}
        </div>

        {activeFilterChips.length > 0 ? (
          <AdmissionsFilterChips
            countLabel={`Filters (${activeFilterChips.length})`}
            chips={activeFilterChips.map((chip) => ({
              id: chip.key,
              label: chip.label,
              onRemove: () => navPush(hrefFor({ ...chip.clear, page: 1 })),
            }))}
            resetLabel="Clear all"
            onReset={() => {
              // Hard-clear query filters; soft push can stall behind leads RSC remount.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.assign(BASE);
            }}
          />
        ) : null}
      </div>

      <AdmissionsLeadsFilterPanel
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        applied={leadDeskDraftFromFilters({
          status: filters.status,
          source: filters.source,
          closingSource: filters.closingSource,
          assignedToUserId: filters.assignedToUserId,
          programmeId: filters.programmeId,
          followUpDue: filters.followUpDue,
          journey: filters.journey,
          campaign: filters.campaign,
          createdPreset: filters.createdPreset,
          createdFrom: filters.createdFrom,
          createdTo: filters.createdTo,
          activityPreset: filters.activityPreset,
          activityFrom: filters.activityFrom,
          activityTo: filters.activityTo,
          followUpPreset: filters.followUpPreset,
          followUpFrom: filters.followUpFrom,
          followUpTo: filters.followUpTo,
          createdByUserId: filters.createdByUserId,
          vendor: filters.vendor,
          creationMethod: filters.creationMethod,
          importPreset: filters.importPreset,
          importFrom: filters.importFrom,
          importTo: filters.importTo,
        })}
        activeSources={activeSources}
        staffOptions={canManageLeadOps ? staffOptions : []}
        programmes={programmes}
        showStaffAssignmentFilter={canManageLeadOps}
        onReset={() => {
          setFiltersOpen(false);
          navPush(BASE);
        }}
        onApply={(draft: LeadDeskFilterDraft) => {
          setFiltersOpen(false);
          navPush(
            hrefFor({
              ...draft,
              page: 1,
            }),
          );
        }}
      />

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
            {canAssignLeads ? (
              (() => {
                const selected = leads.filter((lead) => selectedLeadIds.has(lead.id));
                const unassignedSelected = selected.filter((lead) => !lead.assigned_to_user_id);
                const assignedSelected = selected.filter((lead) => Boolean(lead.assigned_to_user_id));
                const isMixed = unassignedSelected.length > 0 && assignedSelected.length > 0;

                if (isMixed) {
                  return (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setAssignTarget({
                            mode: "bulk",
                            leadIds: unassignedSelected.map((l) => l.id),
                            unassignedCount: unassignedSelected.length,
                            assignedCount: 0,
                            operationType: "assign",
                          });
                        }}
                      >
                        Assign {unassignedSelected.length} Unassigned
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setAssignTarget({
                            mode: "bulk",
                            leadIds: assignedSelected.map((l) => l.id),
                            unassignedCount: 0,
                            assignedCount: assignedSelected.length,
                            operationType: "reassign",
                          });
                        }}
                      >
                        Reassign {assignedSelected.length} Assigned
                      </Button>
                    </div>
                  );
                }

                if (assignedSelected.length > 0) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setAssignTarget({
                          mode: "bulk",
                          leadIds: assignedSelected.map((l) => l.id),
                          unassignedCount: 0,
                          assignedCount: assignedSelected.length,
                          operationType: "reassign",
                        });
                      }}
                    >
                      Reassign
                    </Button>
                  );
                }

                return (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setAssignTarget({
                        mode: "bulk",
                        leadIds: unassignedSelected.map((l) => l.id),
                        unassignedCount: unassignedSelected.length,
                        assignedCount: 0,
                        operationType: "assign",
                      });
                    }}
                  >
                    Assign
                  </Button>
                );
              })()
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
               loading={bulkDeletePending} loadingLabel="Archiving…">
                Archive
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

      {filters.queue === "HISTORY" ? (
        <AdmissionsSectionCard
          title="Assignment History"
          actions={
            canManageLeadOps ? (
              <Button asChild size="sm" variant="outline">
                <a href="/admissions/leads/assignment-history/export" download>
                  <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  Export CSV
                </a>
              </Button>
            ) : null
          }
        >
          {!assignmentHistory || assignmentHistory.length === 0 ? (
            <AdmissionsEmptyState
              title="No assignment history found"
              description="Lead assignments and reassignments will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <AdmissionsDataTable stickyHeader>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Lead Reference</th>
                    <th>Action</th>
                    <th>Previous Owner</th>
                    <th>New Owner</th>
                    <th>Operator Reason</th>
                    <th>Remarks</th>
                    <th>Actor</th>
                    <th>Batch ID</th>
                  </tr>
                </thead>
                <tbody>
                  {assignmentHistory.map((item) => {
                    const isReassignment = Boolean(item.previous_owner_user_id);
                    return (
                      <tr key={item.id}>
                        <td className="whitespace-nowrap text-[11px] text-[var(--issm-muted)]">
                          {formatAdmissionDateTime(item.performed_at, timeZone)}
                        </td>
                        <td>
                          <span className="block font-semibold text-[var(--issm-ink)]">
                            {item.lead_name ?? item.lead_id.slice(0, 8)}
                          </span>
                          {item.lead_number ? (
                            <span className="block font-mono text-[10px] text-[var(--issm-muted)]">
                              {item.lead_number}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold",
                              isReassignment
                                ? "bg-amber-100 text-amber-800"
                                : "bg-blue-100 text-blue-800",
                            )}
                          >
                            {isReassignment ? "Reassignment" : "Initial Assignment"}
                          </span>
                        </td>
                        <td className="text-[11px]">
                          {item.previous_owner_name ??
                            (item.previous_owner_user_id
                              ? item.previous_owner_user_id.slice(0, 8)
                              : "—")}
                        </td>
                        <td className="text-[11px] font-medium">
                          {item.new_owner_name ??
                            (item.new_owner_user_id
                              ? item.new_owner_user_id.slice(0, 8)
                              : "Unassigned")}
                        </td>
                        <td className="max-w-[12rem] truncate text-[11px]" title={item.reason ?? ""}>
                          {item.reason ?? "—"}
                        </td>
                        <td className="max-w-[10rem] truncate text-[11px] text-[var(--issm-muted)]" title={item.admin_remarks ?? ""}>
                          {item.admin_remarks ?? "—"}
                        </td>
                        <td className="text-[11px] text-[var(--issm-muted)]">
                          {item.performed_by_name ??
                            (item.performed_by ? item.performed_by.slice(0, 8) : "System")}
                        </td>
                        <td className="font-mono text-[10px] text-[var(--issm-muted)]">
                          {item.operation_batch_id ? item.operation_batch_id.slice(0, 8) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </AdmissionsDataTable>
            </div>
          )}
        </AdmissionsSectionCard>
      ) : (
        <AdmissionsSectionCard
          title="Leads"
          className={cn("transition-opacity duration-150", isNavPending && "opacity-60")}
        >
        {/* Failed loads must never paint as a successful zero-record empty state. */}
        {loadError ? null : leads.length === 0 ? (
          <AdmissionsEmptyState
            title={
              hasActiveLeadFilters
                ? "No leads match these filters"
                : "No leads yet"
            }
            description={
              hasActiveLeadFilters
                ? "Adjust filters or create a new lead to get started."
                : canManageLeads
                  ? "New website and staff-created leads will appear here."
                  : "Leads assigned to you will appear here."
            }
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
            {/* Desktop table — keep tablet/phone on premium cards to avoid page-level overflow */}
            <div className="hidden min-[1025px]:block">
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
                        label="Source / Vendor"
                        value={filters.source}
                        options={leadSourceFilterOptions}
                        onChange={(value) => {
                          navPush(hrefFor({ source: value, page: 1 }));
                        }}
                      />
                    </th>
                    <th className="hidden xl:table-cell">Added by</th>
                    <th>Assigned</th>
                    <th>
                      <TableHeaderFilter
                        label="Status"
                        value={filters.status}
                        options={ADMISSION_LEAD_STATUSES.map((status) => ({
                          value: status,
                          label: ADMISSION_LEAD_STATUS_LABELS[status],
                        }))}
                        onChange={(value) => {
                          navPush(hrefFor({ status: value, page: 1 }));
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
                    const name = admissionLeadDisplayName(lead);
                    const journey = leadListJourney(lead);
                    const sourceView = formatLeadListSource(
                      lead.source_vendor_label ?? admissionLeadSourceLabel(lead.source),
                      sourceExtrasByLeadId[lead.id],
                    );
                    const addedBy = lead.added_by_label ?? "—";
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
                              <span className="mt-0.5 block max-w-[12rem] truncate text-[10px] text-[var(--issm-muted)] xl:hidden">
                                Added: {addedBy}
                              </span>
                            </span>
                          </button>
                        </td>
                        <td>
                          <div className="space-y-0.5">
                            <span className="block text-[11px] text-[var(--issm-ink)]">{lead.mobile}</span>
                            {lead.email?.trim() ? (
                              <span className="block max-w-[10rem] truncate text-[10px] text-[var(--issm-muted)]">
                                {lead.email}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="hidden max-w-[7rem] truncate text-[11px] lg:table-cell">
                          {lead.programme_code ?? "—"}
                        </td>
                        <td className="hidden max-w-[9rem] text-[11px] lg:table-cell" title={sourceView.title}>
                          <span className="inline-flex max-w-full flex-col gap-0.5">
                            <span className="inline-flex max-w-full items-center gap-1">
                              <span className="truncate rounded bg-[var(--issm-bg)] px-1.5 py-0.5 font-medium text-[var(--issm-ink)]">
                                {sourceView.primary}
                              </span>
                              {sourceView.badge ? (
                                <span className="shrink-0 rounded bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--issm-muted)]">
                                  {sourceView.badge}
                                </span>
                              ) : null}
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
                        <td>
                          {canAssignLeads && lead.status !== "CONVERTED" ? (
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
                            <LeadListContactActions
                              institutionId={institutionId}
                              leadId={lead.id}
                              mobile={lead.mobile}
                              email={lead.email}
                              onWhatsAppCompose={() => {
                                setComposeLead(lead);
                                setComposeChannel("whatsapp");
                              }}
                              onEmailCompose={
                                canSendStudentRecordEmail
                                  ? () => {
                                      setComposeLead(lead);
                                      setComposeChannel("email");
                                      setEmailComposerKey((value) => value + 1);
                                    }
                                  : undefined
                              }
                            />
                            {canAssignLeads && lead.status !== "CONVERTED" ? (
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
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </AdmissionsDataTable>
            </div>

            {/* Mobile / tablet cards — dedicated CRM cards, not a compressed table */}
            <div className="space-y-3 min-[1025px]:hidden">
              {leads.map((lead) => {
                const name = admissionLeadDisplayName(lead);
                const fu = followUpLabel(lead.next_follow_up_at, timeZone);
                const journey = leadListJourney(lead);
                const sourceView = formatLeadListSource(
                  lead.source_vendor_label ?? admissionLeadSourceLabel(lead.source),
                  sourceExtrasByLeadId[lead.id],
                );
                return (
                  <article
                    key={lead.id}
                    className="rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 shadow-[var(--issm-shadow-soft)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        {canSelectLeads && lead.status !== "CONVERTED" ? (
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4"
                            aria-label={`Select lead ${lead.lead_number}`}
                            checked={selectedLeadIds.has(lead.id)}
                            onChange={() => toggleLead(lead.id)}
                          />
                        ) : null}
                        <div className="min-w-0">
                          <p className="m-0 issm-adm-truncate-name text-[15px] font-bold text-[var(--issm-ink)]">
                            {name}
                          </p>
                          <p className="m-0 mt-0.5 font-mono text-[11px] text-[var(--issm-muted)]">
                            {lead.lead_number}
                          </p>
                        </div>
                      </div>
                      <AdmissionsStatusBadge
                        domain="lead"
                        value={lead.status}
                        tone={toneForLeadStatus(lead.status)}
                      />
                    </div>

                    <div className="mt-3 space-y-1.5 text-[13px]">
                      {lead.programme_code || lead.programme_name ? (
                        <p className="m-0 issm-adm-truncate-name font-medium text-[var(--issm-ink)]">
                          {lead.programme_code
                            ? `${lead.programme_code}${lead.programme_name ? ` · ${lead.programme_name}` : ""}`
                            : lead.programme_name}
                        </p>
                      ) : (
                        <p className="m-0 text-[var(--issm-muted)]">No programme</p>
                      )}
                      <p className="m-0 text-[12px] text-[var(--issm-muted)]" title={sourceView.title}>
                        Source / Vendor: {sourceView.primary}
                        {sourceView.badge ? ` ${sourceView.badge}` : ""}
                        {lead.creation_method_label ? ` · ${lead.creation_method_label}` : ""}
                      </p>
                      <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                        Added by: {lead.added_by_label ?? "—"}
                      </p>
                      <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                        Assigned:{" "}
                        {lead.assigned_to_name ?? (
                          <span className="font-semibold text-[var(--issm-amber)]">Unassigned</span>
                        )}
                      </p>
                      <p
                        className={cn(
                          "m-0 text-[12px]",
                          fu.tone === "danger" && "font-semibold text-[var(--issm-danger)]",
                          fu.tone === "warning" && "font-semibold text-[var(--issm-amber)]",
                          fu.tone === "neutral" && "text-[var(--issm-muted)]",
                        )}
                      >
                        Next follow-up: {fu.label}
                      </p>
                      {journey.href ? (
                        <Link
                          href={journey.href}
                          className="inline-block text-[12px] font-semibold text-[var(--issm-navy)] no-underline hover:underline"
                        >
                          {journey.label}
                        </Link>
                      ) : null}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--issm-line)] pt-3">
                      <LeadListContactActions
                        institutionId={institutionId}
                        leadId={lead.id}
                        mobile={lead.mobile}
                        email={lead.email}
                        layout="icons"
                        onWhatsAppCompose={() => {
                          setComposeLead(lead);
                          setComposeChannel("whatsapp");
                        }}
                        onEmailCompose={
                          canSendStudentRecordEmail
                            ? () => {
                                setComposeLead(lead);
                                setComposeChannel("email");
                                setEmailComposerKey((value) => value + 1);
                              }
                            : undefined
                        }
                      />
                      <LeadListActionIcon title="Quick View" onClick={() => openDesk(lead.id)}>
                        <PanelRightOpen className="h-3.5 w-3.5" aria-hidden />
                      </LeadListActionIcon>
                      <Button asChild size="sm" className="min-h-11">
                        <Link href={`/admissions/leads/${lead.id}`}>Open Profile</Link>
                      </Button>
                      {canAssignLeads && lead.status !== "CONVERTED" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-11"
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
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
        <div className="mt-4 space-y-2 border-t border-[var(--issm-line)] pt-3">
          <p className="m-0 text-[11px] text-[var(--issm-muted)]">
            {total} record{total === 1 ? "" : "s"} · page {page} of {totalPages}
          </p>
          <DataTablePagination
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={pageSize}
            getPageHref={(nextPage) => hrefFor({ page: nextPage })}
            pending={isNavPending}
            alwaysShow
          />
        </div>
      </AdmissionsSectionCard>
      )}

      {canManageLeads ? (
        <NewLeadModal
          open={createOpen}
          onClose={closeCreateModal}
          institutionId={institutionId}
          canManageLeadOps={canManageLeadOps}
          canAssignLeads={canAssignLeads}
          staffOptions={staffOptions}
          programmes={programmes}
          openOfferings={openOfferings}
          activeSources={activeSources}
          duplicateLeads={duplicateLeads}
          duplicateApplicants={duplicateApplicants}
          restrictedDuplicateCount={restrictedDuplicateCount}
          checkingDuplicates={dupPending}
          onCheckDuplicates={(mobile, email) => {
            startDup(() => {
              router.push(hrefFor({ draftMobile: mobile, draftEmail: email, create: true }));
            });
          }}
        />
      ) : null}

      {canAssignLeads ? (
        <LeadAssignDialog
          open={Boolean(assignTarget)}
          onClose={() => setAssignTarget(null)}
          onSuccess={() => setSelectedLeadIds(new Set())}
          target={assignTarget}
          staffOptions={staffOptions}
          institutionId={institutionId}
          expectedActorUserId={currentUserId}
        />
      ) : null}

      <LeadCommunicationComposerShell
        open={composeChannel === "whatsapp" && composeLead != null}
        onClose={() => {
          setComposeChannel(null);
          setComposeLead(null);
        }}
        studentName={
          composeLead ? admissionLeadDisplayName(composeLead) || composeLead.lead_number : ""
        }
        mobile={composeLead?.mobile ?? ""}
        onOpenWhatsApp={() => {
          if (!composeLead) return;
          const formData = new FormData();
          formData.set("institutionId", institutionId);
          formData.set("leadId", composeLead.id);
          formData.set("channel", "WHATSAPP");
          void logLeadChannelInitiationAction(formData);
        }}
      />

      {composeLead && canSendStudentRecordEmail ? (
        <StudentEmailComposer
          key={emailComposerKey}
          open={composeChannel === "email"}
          onClose={() => {
            setComposeChannel(null);
            setComposeLead(null);
          }}
          stage="LEAD"
          studentName={admissionLeadDisplayName(composeLead) || composeLead.lead_number}
          stageLabel={composeLead.status}
          recipientEmail={composeLead.email}
          contextLabel={`${composeLead.lead_number}${composeLead.programme_name ? ` · ${composeLead.programme_name}` : ""}`}
          leadId={composeLead.id}
          applicationId={composeLead.converted_application_id}
          canSchedule={canScheduleStudentRecordEmail}
          canWriteCustom={canWriteCustomEmailContent}
          institutionSenderLabel={institutionSenderLabel}
        />
      ) : null}
    </div>
  );
}
