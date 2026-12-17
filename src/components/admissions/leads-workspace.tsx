"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type MouseEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LeadDeskDataTable } from "@/components/admissions/lead-desk-data-table";
import { LeadDeskRowActions } from "@/components/admissions/lead-desk-row-actions";
import {
  LeadDeskQueueCountsSyncProvider,
  useLeadDeskQueueCountsSync,
} from "@/components/admissions/lead-desk-queue-counts-sync";
import {
  LeadDeskDeferredSyncProvider,
  useLeadDeskDeferredSync,
} from "@/components/admissions/lead-desk-deferred-sync";
import {
  LeadDeskDateRangeBar,
  type LeadDeskDateRangeValue,
} from "@/components/admissions/lead-desk-date-range-bar";
import { LeadDeskSubnav } from "@/components/admissions/lead-desk-subnav";
import { LeadQueueSummaryCards } from "@/components/admissions/lead-queue-cards";
import { ChangePrimarySourceEditor } from "@/components/admissions/change-primary-source-editor";
import type { AdmissionDateRangePreset } from "@/lib/admissions/date-range-presets";
import {
  AdmissionsBackButton,
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsFilterTrigger,
  AdmissionsLoadingState,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  toneForLeadStatus,
} from "@/components/admissions/ui";
import {
  LEAD_DESK_DEFAULT_PAGE_SIZE,
  LEAD_DESK_PAGE_SIZES,
  leadDeskHasExtraFilters,
  resolveLeadDeskListTotal,
} from "@/lib/admissions/lead-desk-table";
import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import {
  buildIssmServerPageMeta,
  resolveIssmServerPaginationControls,
} from "@/lib/datatable/server-page";
import {
  AdmissionsLeadWorkspaceDrawer,
  type LeadWorkspaceDeskData,
} from "@/components/admissions/lead-workspace-drawer";
import {
  AdmissionsLeadsFilterPanel,
  leadDeskDraftFromFilters,
  type LeadDeskFilterDraft,
} from "@/components/admissions/leads-filter-panel";
import { LeadListPostCallHost } from "@/components/admissions/lead-list-call-outcome-modal";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { LeadDeleteDialog } from "@/components/admissions/lead-delete-dialog";
import {
  LeadAssignDialog,
  type LeadAssignTarget,
} from "@/components/admissions/lead-assign-dialog";
import {
  LeadCommunicationComposerShell,
  type WhatsAppComposerActionPayload,
  type WhatsAppComposerActionResult,
} from "@/components/admissions/lead-communication-composer-shell";
import type {
  LeadCallSummary,
  LeadWhatsAppSummary,
} from "@/lib/admissions/lead-communication-status";
import { NewLeadModal } from "@/components/admissions/new-lead-modal";
import { StudentEmailComposer } from "@/components/admissions/student-email-composer";
import {
  fetchLeadDeskBootstrapClient,
  fetchLeadDeskDrawerClient,
  fetchLeadDeskPageClient,
  isLeadDeskAuthFailure,
  leadDeskCursorFromRows,
  type LeadDeskClientErrorCode,
  type LeadDeskPageCursor,
} from "@/lib/admissions/lead-desk-page-client";
import { loginHrefWithReturn, MODULE_LOGIN } from "@/lib/modules/paths";
import { logLeadChannelInitiationAction } from "@/server/actions/admissions-leads";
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
  leadListSourceName,
  type LeadListSourceExtras,
} from "@/lib/admissions/lead-list-presentation";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  ADMISSION_LEAD_SOURCES,
  ADMISSION_LEAD_STATUS_LABELS,
  admissionLeadDisplayName,
  admissionLeadSourceLabel,
  type AdmissionApplicant,
  type AdmissionLead,
  type AdmissionLeadAssignmentEvent,
  type AdmissionLeadListItem,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

const BASE = "/admissions/leads";
/** Skip repeat KPI/page-2 fetches when Lead Desk remounts within this window. */
let deskMetaWarmedAt = 0;

type StaffOption = { id: string; full_name: string; email: string; role_code: string };
type ProgrammeOption = { id: string; code: string; name: string };
type OfferingOption = { id: string; label: string; programme_id?: string };

export type LeadQueueCounts = {
  ALL: number;
  MY: number;
  UNASSIGNED: number;
  ASSIGNED: number;
  NEEDS_FOLLOW_UP: number;
  OVERDUE: number;
  QUALIFIED: number;
  CONVERTED: number;
};

/** Last badge totals, so a remount does not flash dashes while counts refresh. */
let rememberedQueueCounts: LeadQueueCounts | null = null;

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
  if (!value) return { label: "", tone: "neutral" };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { label: "", tone: "neutral" };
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

function MobileLeadMobNoRow({ mobile }: { mobile: string }) {
  const [copied, setCopied] = useState(false);
  const display = mobile.trim();
  const canCopy = Boolean(display);

  async function copyNumber(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!canCopy) return;
    try {
      await navigator.clipboard.writeText(display);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="flex items-center gap-1 whitespace-nowrap text-[12px] leading-snug">
      <span className="font-medium text-[var(--issm-muted)]">Mob No : </span>
      <span className="text-[var(--issm-ink)]" title={display || undefined}>
        {display}
      </span>
      {canCopy ? (
        <button
      type="button"
          className={cn(
            "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] transition-colors",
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

type LeadDeskWorkspaceFilters = {
  search: string;
  sort: string | null;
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
  importBatchId?: string;
  /** Comma-separated lead ids from notification Open / deep links. */
  ids?: string;
};

function deskFiltersCacheKey(next: LeadDeskWorkspaceFilters) {
  return JSON.stringify({
    search: next.search,
    status: next.status,
    source: next.source,
    closingSource: next.closingSource,
    assignedToUserId: next.assignedToUserId,
    programmeId: next.programmeId,
    followUpDue: next.followUpDue,
    queue: next.queue,
    journey: next.journey,
    campaign: next.campaign,
    createdPreset: next.createdPreset,
    createdFrom: next.createdFrom,
    createdTo: next.createdTo,
    activityPreset: next.activityPreset,
    activityFrom: next.activityFrom,
    activityTo: next.activityTo,
    followUpPreset: next.followUpPreset,
    followUpFrom: next.followUpFrom,
    followUpTo: next.followUpTo,
    createdByUserId: next.createdByUserId,
    vendor: next.vendor,
    creationMethod: next.creationMethod,
    importPreset: next.importPreset,
    importFrom: next.importFrom,
    importTo: next.importTo,
    importBatchId: next.importBatchId ?? "",
    ids: next.ids ?? "",
  });
}

function buildDeskListInput(
  nextFilters: LeadDeskWorkspaceFilters,
  nextPage: number,
  nextPageSize: number,
  options?: {
    cursor?: LeadDeskPageCursor | null;
    skipAttribution?: boolean;
    skipCount?: boolean;
  },
) {
  return {
    page: nextPage,
    pageSize: nextPageSize,
    search: nextFilters.search,
    status: nextFilters.status,
    source: nextFilters.source,
    closingSource: nextFilters.closingSource,
    assignedToUserId: nextFilters.assignedToUserId,
    programmeId: nextFilters.programmeId,
    followUpDue: nextFilters.followUpDue,
    queue: nextFilters.queue,
    journey: nextFilters.journey,
    campaign: nextFilters.campaign,
    createdPreset: nextFilters.createdPreset,
    createdFrom: nextFilters.createdFrom,
    createdTo: nextFilters.createdTo,
    activityPreset: nextFilters.activityPreset,
    activityFrom: nextFilters.activityFrom,
    activityTo: nextFilters.activityTo,
    followUpPreset: nextFilters.followUpPreset,
    followUpFrom: nextFilters.followUpFrom,
    followUpTo: nextFilters.followUpTo,
    createdByUserId: nextFilters.createdByUserId,
    vendor: nextFilters.vendor,
    creationMethod: nextFilters.creationMethod,
    importPreset: nextFilters.importPreset,
    importFrom: nextFilters.importFrom,
    importTo: nextFilters.importTo,
    ...(nextFilters.importBatchId ? { importBatchId: nextFilters.importBatchId } : {}),
    ...(nextFilters.ids ? { ids: nextFilters.ids } : {}),
    ...(options?.cursor
      ? { afterCreatedAt: options.cursor.createdAt, afterId: options.cursor.id }
      : {}),
    ...(options?.skipAttribution ? { skipAttribution: true } : {}),
    ...(options?.skipCount ? { skipCount: true } : {}),
  };
}

export function AdmissionsLeadsWorkspace(
  props: ComponentProps<typeof AdmissionsLeadsWorkspaceView>,
) {
  return (
    <LeadDeskQueueCountsSyncProvider
      initialCounts={props.queueCounts}
      initialUnavailable={props.queueCountsUnavailable}
    >
      <LeadDeskDeferredSyncProvider>
        <AdmissionsLeadsWorkspaceView {...props} />
      </LeadDeskDeferredSyncProvider>
    </LeadDeskQueueCountsSyncProvider>
  );
}

function AdmissionsLeadsWorkspaceView({
  leads,
  total,
  listTotalExact: listTotalExactProp = false,
  page,
  pageSize,
  filters,
  queueCounts,
  queueCountsUnavailable = false,
  queueSummarySlot,
  deferredSlot = null,
  bootstrapClient = false,
  warmPage2 = null,
  createMode = false,
  staffOptions: staffOptionsProp,
  programmes: programmesProp,
  openOfferings: openOfferingsProp,
  duplicateLeads,
  duplicateApplicants,
  restrictedDuplicateCount = 0,
  draftMobile = "",
  draftEmail = "",
  institutionId,
  currentUserId,
  canManageLeads,
  canManageLeadOps = false,
  canBulkImportLeads = false,
  canAssignLeads = false,
  canManageLeadSources = false,
  canViewUnassignedLeads = false,
  activeSources: activeSourcesProp = [],
  sourceExtrasByLeadId = {},
  configured,
  loadError,
  secondaryError: secondaryErrorProp,
  roleLabel: _roleLabel,
  initialMode = "list",
  deskData = null,
  deskId = "",
  deskLoadFailed = false,
  timeZone: timeZoneProp = null,
  canSendStudentRecordEmail = false,
  canScheduleStudentRecordEmail = false,
  canWriteCustomEmailContent = false,
  institutionSenderLabel = "Institution admissions sender",
  whatsAppProviderConfigured: _whatsAppProviderConfigured = false,
  assignmentHistory = [],
}: {
  leads: AdmissionLeadListItem[];
  total: number;
  /** Initial RSC list total is an exact filtered COUNT. */
  listTotalExact?: boolean;
  page: number;
  pageSize: number;
  filters: LeadDeskWorkspaceFilters;
  queueCounts?: LeadQueueCounts;
  /** True when KPI queries failed — show unavailable, never fake zeros. */
  queueCountsUnavailable?: boolean;
  /** Optional streamed/suspense queue summary slot. */
  queueSummarySlot?: React.ReactNode;
  /** Streamed exact total + catalogues (does not block first page paint). */
  deferredSlot?: React.ReactNode;
  /** When true, mount fills rows/KPIs/catalogues via desk-bootstrap JSON (not RSC Suspense). */
  bootstrapClient?: boolean;
  /** SSR-warmed page 2 window so Next is instant without a client desk-page round-trip. */
  warmPage2?: {
    rows: AdmissionLeadListItem[];
    total: number;
    page: number;
    pageSize: number;
  } | null;
  createMode?: boolean;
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
  /** Prefill for New Lead duplicate check (from ?draftMobile=). */
  draftMobile?: string;
  draftEmail?: string;
  institutionId: string;
  currentUserId?: string;
  canManageLeads: boolean;
  canManageLeadOps?: boolean;
  /** Bulk import nav — Lead Ops or scoped capability grant. */
  canBulkImportLeads?: boolean;
  /** Assign / reassign ownership — Admin + GSA only (not Manager). */
  canAssignLeads?: boolean;
  /** Pencil edit primary source — Global Super Admin / Admissions Admin. */
  canManageLeadSources?: boolean;
  /** Unassigned queue visibility — Admin + GSA only (not Manager). */
  canViewUnassignedLeads?: boolean;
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
  const deferred = useLeadDeskDeferredSync();
  const queueSync = useLeadDeskQueueCountsSync();
  const staffOptions = deferred?.catalogues?.staffOptions?.length
    ? (deferred.catalogues.staffOptions as StaffOption[])
    : staffOptionsProp;
  const programmes = deferred?.catalogues?.programmes?.length
    ? deferred.catalogues.programmes
    : programmesProp;
  const openOfferings = deferred?.catalogues?.openOfferings?.length
    ? deferred.catalogues.openOfferings
    : openOfferingsProp;
  const activeSources = deferred?.catalogues?.activeSources?.length
    ? deferred.catalogues.activeSources
    : activeSourcesProp;
  const filterSources = deferred?.catalogues?.filterSources?.length
    ? deferred.catalogues.filterSources
    : activeSources;
  const importBatches = useMemo(
    () => deferred?.catalogues?.importBatches ?? [],
    [deferred?.catalogues?.importBatches],
  );
  const timeZone = deferred?.catalogues?.timeZone ?? timeZoneProp;
  const secondaryError = deferred?.catalogues?.secondaryError ?? secondaryErrorProp;

  const router = useRouter();
  const { report } = useGuardedMutation();
  const [createOpen, setCreateOpen] = useState(initialMode === "create");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState(filters.search); // kept for filter chip sync / legacy mobile
  const [mobileSelectOpen, setMobileSelectOpen] = useState(false);
  const [mobileSelectDraft, setMobileSelectDraft] = useState("");
  const [mobileSelectError, setMobileSelectError] = useState<string | null>(null);
  const [mobileSelectPending, setMobileSelectPending] = useState(false);
  const [composeLead, setComposeLead] = useState<AdmissionLeadListItem | null>(null);
  const [composeChannel, setComposeChannel] = useState<"whatsapp" | "email" | null>(null);
  const [isNavPending, startNav] = useTransition();
  const [isListPending, setIsListPending] = useState(
    () => Boolean(bootstrapClient) && configured && !loadError && leads.length === 0,
  );
  const [clientListError, setClientListError] = useState<{
    message: string;
    code?: LeadDeskClientErrorCode;
  } | null>(null);
  const [clientMetaError, setClientMetaError] = useState<{
    message: string;
    code?: LeadDeskClientErrorCode;
  } | null>(null);
  const isBusy = isNavPending || isListPending;
  const admissionsSignInHref = loginHrefWithReturn("/admissions/leads", MODULE_LOGIN.ADMISSIONS);
  const ssrAuthFailure =
    Boolean(loadError) &&
    /sign in required|session expired|unauthor/i.test(loadError ?? "");
  const [liveDeskId, setLiveDeskId] = useState(deskId || "");
  const [liveDeskData, setLiveDeskData] = useState<LeadWorkspaceDeskData | null>(deskData);
  const [liveDeskLoading, setLiveDeskLoading] = useState(false);
  const [liveDeskFailed, setLiveDeskFailed] = useState(deskLoadFailed);
  const [liveDeskTab, setLiveDeskTab] = useState<"overview" | "journey">("overview");
  const deskAbortRef = useRef<AbortController | null>(null);
  // Client-applied filters (Go / search) — avoid full RSC remount for list changes.
  const [appliedFilters, setAppliedFilters] = useState(filters);
  // Page windows are fetched client-side (no RSC). Keep rows visible; cache neighbors.
  const [liveLeads, setLiveLeads] = useState(leads);
  const [sourceOverrides, setSourceOverrides] = useState<
    Record<string, { sourceId: string; sourceName: string }>
  >({});
  const [livePage, setLivePage] = useState(page);
  const [livePageSize, setLivePageSize] = useState(pageSize);
  const [liveListTotal, setLiveListTotal] = useState(total);
  const [liveListTotalExact, setLiveListTotalExact] = useState(listTotalExactProp);
  const shellBootstrapDoneRef = useRef(false);
  const pageCacheRef = useRef<
    Map<
      string,
      {
        rows: AdmissionLeadListItem[];
        total: number;
        totalExact: boolean;
        nextCursor: LeadDeskPageCursor | null;
      }
    >
  >(new Map());
  const pageFetchGenRef = useRef(0);
  const pageAbortRef = useRef<AbortController | null>(null);

  const propsFilterKey = useMemo(() => deskFiltersCacheKey(filters), [filters]);
  const filterCacheKey = useMemo(
    () => deskFiltersCacheKey(appliedFilters),
    [appliedFilters],
  );
  // Content fingerprint — ignores unstable array/object identities from RSC.
  const propsListSyncKey = `${propsFilterKey}|${page}|${pageSize}|${total}|${listTotalExactProp ? 1 : 0}|${leads.length}|${leads[0]?.id ?? ""}|${leads[leads.length - 1]?.id ?? ""}`;
  const [syncedPropsListKey, setSyncedPropsListKey] = useState(propsListSyncKey);
  if (propsListSyncKey !== syncedPropsListKey) {
    setSyncedPropsListKey(propsListSyncKey);
    setAppliedFilters(filters);
    setLivePage(page);
    setLivePageSize(pageSize);
    // Client bootstrap owns rows when SSR shell is empty — do not clobber fetched rows
    // with the provisional empty RSC payload.
    if (leads.length > 0 || !bootstrapClient) {
      setLiveLeads(leads);
    }
    if (listTotalExactProp) {
      setLiveListTotal(total);
      setLiveListTotalExact(true);
    } else if (total > 0) {
      setLiveListTotal((prev) => (prev > 0 ? prev : total));
    }
  }

  // Page-window cache is a ref — update outside render (no setState).
  useEffect(() => {
    if (leads.length > 0 || !bootstrapClient) {
      pageCacheRef.current.clear();
      pageCacheRef.current.set(`${propsFilterKey}|${page}|${pageSize}`, {
        rows: leads,
        total,
        totalExact: listTotalExactProp,
        nextCursor: leadDeskCursorFromRows(leads),
      });
      if (warmPage2 && warmPage2.rows.length > 0) {
        pageCacheRef.current.set(
          `${propsFilterKey}|${warmPage2.page}|${warmPage2.pageSize}`,
          {
            rows: warmPage2.rows,
            total: warmPage2.total,
            totalExact: listTotalExactProp,
            nextCursor: leadDeskCursorFromRows(warmPage2.rows),
          },
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync on fingerprint only
  }, [propsListSyncKey]);

  // Streamed exact COUNT from deferred Suspense (does not block first page paint).
  const deferredListTotalKey =
    deferred?.listTotalReady && deferred.listTotal
      ? `${deferred.listTotal.total}|${deferred.listTotal.totalExact ? 1 : 0}`
      : "";
  const [syncedDeferredListTotalKey, setSyncedDeferredListTotalKey] = useState("");
  if (
    deferredListTotalKey &&
    deferredListTotalKey !== syncedDeferredListTotalKey &&
    deferred?.listTotal
  ) {
    setSyncedDeferredListTotalKey(deferredListTotalKey);
    setLiveListTotal(deferred.listTotal.total);
    setLiveListTotalExact(deferred.listTotal.totalExact);
  }

  function navPush(href: string) {
    startNav(() => {
      router.push(href);
    });
  }

  // Keep search input synchronized with external filter changes (e.g., reset, chip removal).
  useEffect(() => {
    const id = window.setTimeout(() => setSearchDraft(appliedFilters.search), 0);
    return () => window.clearTimeout(id);
  }, [appliedFilters.search]);
  const [assignTarget, setAssignTarget] = useState<LeadAssignTarget | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  /** Assignment meta for selected IDs (needed when selection spans beyond the loaded page). */
  const [selectedLeadMeta, setSelectedLeadMeta] = useState<
    Map<string, { assignedToUserId: string | null }>
  >(() => new Map());
  const [dupPending, startDup] = useTransition();
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const updateLeadRowCommunication = useCallback(
    (
      leadId: string,
      patch: Partial<
        Pick<
          AdmissionLeadListItem,
          "status" | "last_call_outcome" | "call_summary" | "whatsapp_summary"
        >
      >,
    ) => {
      setLiveLeads((rows) =>
        rows.map((row) => (row.id === leadId ? { ...row, ...patch } : row)),
      );
      for (const [key, entry] of pageCacheRef.current.entries()) {
        if (entry.rows.some((row) => row.id === leadId)) {
          pageCacheRef.current.set(key, {
            ...entry,
            rows: entry.rows.map((row) =>
              row.id === leadId ? { ...row, ...patch } : row,
            ),
          });
        }
      }
    },
    [],
  );

  const handleCallInitiated = useCallback(
    (leadId: string, summary: LeadCallSummary) => {
      updateLeadRowCommunication(leadId, { call_summary: summary });
    },
    [updateLeadRowCommunication],
  );

  const handleOpenWhatsAppComposer = useCallback((lead: AdmissionLeadListItem) => {
    setComposeLead(lead);
    setComposeChannel("whatsapp");
  }, []);

  const persistWhatsAppAction = useCallback(
    async (
      lead: AdmissionLeadListItem,
      whatsappStatus: "WHATSAPP_COMPOSED" | "WHATSAPP_OPENED" | "WHATSAPP_SENT_MANUAL",
      payload: WhatsAppComposerActionPayload,
    ): Promise<WhatsAppComposerActionResult> => {
      const formData = new FormData();
      formData.set("institutionId", institutionId);
      formData.set("leadId", lead.id);
      formData.set("channel", "WHATSAPP");
      formData.set("clientManaged", "true");
      formData.set("clientRequestId", payload.clientRequestId);
      formData.set("recipient", payload.recipient);
      formData.set("messageBody", payload.messageBody);
      formData.set("whatsappStatus", whatsappStatus);

      try {
        const result = await logLeadChannelInitiationAction(formData);
        if (!result.ok) {
          const message = result.message || "Could not log WhatsApp activity.";
          const errorSummary: LeadWhatsAppSummary = {
            state: "ERROR",
            statusCode: "ERROR",
            occurredAt: new Date().toISOString(),
            staffName: null,
            messagePreview: null,
            errorMessage: message,
          };
          updateLeadRowCommunication(lead.id, { whatsapp_summary: errorSummary });
          report({ ok: false, message });
          return { ok: false, message };
        }
        const nextSummary: LeadWhatsAppSummary = result.delta?.whatsappSummary ?? {
          state: whatsappStatus === "WHATSAPP_SENT_MANUAL" ? "SENT_CONFIRMED" : "PREPARED",
          statusCode: whatsappStatus,
          occurredAt: new Date().toISOString(),
          staffName: null,
          messagePreview: payload.messageBody.slice(0, 120) || null,
          recipient: payload.recipient,
        };
        updateLeadRowCommunication(lead.id, { whatsapp_summary: nextSummary });
        report({ ok: true, message: result.message });
        return { ok: true };
      } catch {
        const message = "Could not log WhatsApp activity.";
        updateLeadRowCommunication(lead.id, {
          whatsapp_summary: {
            state: "ERROR",
            statusCode: "ERROR",
            occurredAt: new Date().toISOString(),
            staffName: null,
            messagePreview: null,
            errorMessage: message,
          },
        });
        report({ ok: false, message });
        return { ok: false, message };
      }
    },
    [institutionId, report, updateLeadRowCommunication],
  );

  const canSelectLeads = canManageLeads || Boolean(canManageLeadOps);
  const hasExtraLeadFilters = leadDeskHasExtraFilters(appliedFilters);
  const hasActiveLeadFilters = Boolean(
    hasExtraLeadFilters ||
      (appliedFilters.queue &&
        appliedFilters.queue !== "ALL" &&
        appliedFilters.queue !== "MY"),
  );
  // Streamed queue cards publish real KPI totals; parent props stay at zeros until then.
  const syncedQueue = useLeadDeskQueueCountsSync();
  const effectiveQueueCounts = syncedQueue?.ready ? syncedQueue.counts : queueCounts;
  const effectiveQueueUnavailable = syncedQueue
    ? !syncedQueue.ready || syncedQueue.unavailable
    : queueCountsUnavailable;
  const deskListTotal = resolveLeadDeskListTotal({
    listTotal: liveListTotal,
    listTotalExact: liveListTotalExact,
    queue: appliedFilters.queue,
    queueCounts: effectiveQueueCounts,
    queueCountsUnavailable: effectiveQueueUnavailable,
    hasExtraFilters: hasExtraLeadFilters,
    pageRowCount: liveLeads.length,
    page: livePage,
    pageSize: livePageSize,
  });
  const deskListTotalExact =
    liveListTotalExact ||
    (!hasExtraLeadFilters &&
      !effectiveQueueUnavailable &&
      Boolean(effectiveQueueCounts) &&
      appliedFilters.queue !== "HISTORY");
  const mobilePageMeta = buildIssmServerPageMeta(deskListTotal, livePage, livePageSize);
  const mobilePageNav = resolveIssmServerPaginationControls({
    safePage: mobilePageMeta.page,
    totalPages: mobilePageMeta.totalPages,
    rowCount: liveLeads.length,
    pageSize: livePageSize,
    totalExact: deskListTotalExact,
    loading: isBusy,
  });

  function hrefFor(
    next: Partial<typeof filters> & {
      page?: number;
      pageSize?: number;
      sort?: string | null;
      draftMobile?: string;
      draftEmail?: string;
      create?: boolean;
    } = {},
  ) {
    const params = new URLSearchParams();
    const merged = { ...appliedFilters, ...next };
    if (merged.search) params.set("search", merged.search);
    const sortValue =
      next.sort !== undefined ? next.sort : merged.sort;
    if (sortValue) params.set("sort", sortValue);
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
    if (merged.importBatchId) params.set("importBatchId", merged.importBatchId);
    if (merged.ids) params.set("ids", merged.ids);
    if (next.draftMobile) params.set("draftMobile", next.draftMobile);
    if (next.draftEmail) params.set("draftEmail", next.draftEmail);
    const nextPageSize = next.pageSize ?? livePageSize;
    if (nextPageSize && nextPageSize !== LEAD_DESK_DEFAULT_PAGE_SIZE) {
      params.set("pageSize", String(nextPageSize));
    }
    if (next.page && next.page > 1) params.set("page", String(next.page));
    if (next.create || createOpen) params.set("create", "1");
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  function syncDeskPageUrl(
    nextFilters: typeof filters,
    nextPage: number,
    nextPageSize: number,
  ) {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    const merged = { ...nextFilters };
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
    if (merged.importBatchId) params.set("importBatchId", merged.importBatchId);
    if (merged.ids) params.set("ids", merged.ids);
    if (nextPageSize && nextPageSize !== LEAD_DESK_DEFAULT_PAGE_SIZE) {
      params.set("pageSize", String(nextPageSize));
    }
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    const href = qs ? `${BASE}?${qs}` : BASE;
    // replaceState — do not router.push (that remounts the whole RSC ~4s+).
    window.history.replaceState(window.history.state, "", href);
  }

  const resolveForwardCursor = useCallback(
    (
      nextFilters: typeof filters,
      nextPage: number,
      nextPageSize: number,
    ): LeadDeskPageCursor | null => {
      if (nextPage <= 1) return null;
      const prevKey = `${deskFiltersCacheKey(nextFilters)}|${nextPage - 1}|${nextPageSize}`;
      return pageCacheRef.current.get(prevKey)?.nextCursor ?? null;
    },
    [],
  );

  const prefetchDeskPage = useCallback(
    async (
      nextFilters: typeof filters,
      nextPage: number,
      nextPageSize: number,
      knownTotal?: { total: number; totalExact: boolean } | null,
    ) => {
      if (nextPage < 1) return;
      if (knownTotal?.totalExact) {
        const maxPages = Math.max(1, Math.ceil(knownTotal.total / Math.max(1, nextPageSize)));
        if (nextPage > maxPages) return;
      }
      const key = `${deskFiltersCacheKey(nextFilters)}|${nextPage}|${nextPageSize}`;
      if (pageCacheRef.current.has(key)) return;
      try {
        const cursor = resolveForwardCursor(nextFilters, nextPage, nextPageSize);
        const result = await fetchLeadDeskPageClient(
          buildDeskListInput(nextFilters, nextPage, nextPageSize, {
            cursor,
            skipAttribution: true,
            skipCount: true,
          }),
        );
        if (!result.ok) return;
        const preserveExact = !result.totalExact && Boolean(knownTotal?.totalExact);
        pageCacheRef.current.set(key, {
          rows: result.rows,
          total: preserveExact ? knownTotal!.total : result.total,
          totalExact: result.totalExact || preserveExact,
          nextCursor: result.nextCursor ?? leadDeskCursorFromRows(result.rows),
        });
      } catch {
        // Prefetch is best-effort.
      }
    },
    [resolveForwardCursor],
  );

  async function loadDeskPage(
    nextFilters: typeof filters,
    nextPage: number,
    nextPageSize: number,
    options?: {
      clearCache?: boolean;
      showPending?: boolean;
      /** Reuse known exact total — skips COUNT on page-size / Next (faster). */
      reuseTotal?: boolean;
    },
  ) {
    const safeSize = nextPageSize;
    const reuseTotal = Boolean(options?.reuseTotal && liveListTotalExact);
    const maxPagesForReuse = reuseTotal
      ? Math.max(1, Math.ceil(liveListTotal / Math.max(1, safeSize)))
      : null;
    const requestedPage = Math.max(1, Math.floor(nextPage) || 1);
    const safePage =
      maxPagesForReuse != null ? Math.min(requestedPage, maxPagesForReuse) : requestedPage;
    if (options?.clearCache) {
      pageCacheRef.current.clear();
    }
    setAppliedFilters(nextFilters);
    setLivePage(safePage);
    setLivePageSize(safeSize);
    syncDeskPageUrl(nextFilters, safePage, safeSize);

    const key = `${deskFiltersCacheKey(nextFilters)}|${safePage}|${safeSize}`;
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      const effectiveTotal = cached.totalExact
        ? cached.total
        : reuseTotal
          ? liveListTotal
          : cached.total;
      const effectiveTotalExact = cached.totalExact || reuseTotal;
      if (effectiveTotalExact && !cached.totalExact) {
        pageCacheRef.current.set(key, {
          ...cached,
          total: effectiveTotal,
          totalExact: true,
        });
      }
      setLiveLeads(cached.rows);
      setLiveListTotal(effectiveTotal);
      setLiveListTotalExact(effectiveTotalExact);
      const hasNextPage = effectiveTotalExact
        ? safePage * safeSize < effectiveTotal
        : cached.rows.length >= safeSize;
      if (hasNextPage) {
        void prefetchDeskPage(nextFilters, safePage + 1, safeSize, {
          total: effectiveTotal,
          totalExact: effectiveTotalExact,
        });
      }
      if (safePage > 1) {
        void prefetchDeskPage(nextFilters, safePage - 1, safeSize, {
          total: effectiveTotal,
          totalExact: effectiveTotalExact,
        });
      }
      return;
    }

    const gen = ++pageFetchGenRef.current;
    pageAbortRef.current?.abort();
    const abort = new AbortController();
    pageAbortRef.current = abort;
    if (options?.showPending) setIsListPending(true);
    setClientListError(null);
    try {
      const cursor = resolveForwardCursor(nextFilters, safePage, safeSize);
      const result = await fetchLeadDeskPageClient(
        buildDeskListInput(nextFilters, safePage, safeSize, {
          cursor,
          skipAttribution: true,
          skipCount: true,
        }),
        abort.signal,
      );
      if (gen !== pageFetchGenRef.current || abort.signal.aborted) return;
      if (!result.ok) {
        if (result.code === "ABORTED" || result.message === "aborted") return;
        setClientListError({
          message:
            result.message?.trim() ||
            (isLeadDeskAuthFailure(result)
              ? "Sign in required."
              : "Leads could not be loaded. Check your connection and try again."),
          code: result.code,
        });
        return;
      }
      setClientListError(null);
      setLiveLeads(result.rows);
      const resolvedPage = Math.max(1, Math.floor(result.page) || safePage);
      if (resolvedPage !== safePage) {
        setLivePage(resolvedPage);
        syncDeskPageUrl(nextFilters, resolvedPage, safeSize);
      }
      const effectiveTotal = result.totalExact
        ? result.total
        : reuseTotal
          ? liveListTotal
          : result.total;
      const effectiveTotalExact = Boolean(result.totalExact) || reuseTotal;
      setLiveListTotal(effectiveTotal);
      setLiveListTotalExact(effectiveTotalExact);
      const resolvedKey = `${deskFiltersCacheKey(nextFilters)}|${resolvedPage}|${safeSize}`;
      pageCacheRef.current.set(resolvedKey, {
        rows: result.rows,
        total: effectiveTotal,
        totalExact: effectiveTotalExact,
        nextCursor: result.nextCursor ?? leadDeskCursorFromRows(result.rows),
      });
      const hasNextPage = effectiveTotalExact
        ? resolvedPage * safeSize < effectiveTotal
        : result.rows.length >= safeSize;
      if (hasNextPage) {
        void prefetchDeskPage(nextFilters, resolvedPage + 1, safeSize, {
          total: effectiveTotal,
          totalExact: effectiveTotalExact,
        });
      }
      if (resolvedPage > 1) {
        void prefetchDeskPage(nextFilters, resolvedPage - 1, safeSize, {
          total: effectiveTotal,
          totalExact: effectiveTotalExact,
        });
      }
      const pageKnowsTotal = Boolean(result.totalExact) || result.rows.length < safeSize;
      if (!reuseTotal && !pageKnowsTotal) {
        const countGen = gen;
        const nextFilterKey = deskFiltersCacheKey(nextFilters);
        void fetchLeadDeskBootstrapClient({
          ...buildDeskListInput(nextFilters, resolvedPage, safeSize, {
            skipAttribution: true,
            skipCount: true,
          }),
          skipList: true,
          skipCounts: true,
          skipCatalogues: true,
        }).then((meta) => {
          if (countGen !== pageFetchGenRef.current || !meta.ok) return;
          if (!(meta.totalExact || meta.total > 0)) return;
          setLiveListTotal(meta.total);
          setLiveListTotalExact(Boolean(meta.totalExact));
          for (const [cacheKey, cachedEntry] of pageCacheRef.current) {
            if (!cacheKey.startsWith(`${nextFilterKey}|`)) continue;
            pageCacheRef.current.set(cacheKey, {
              ...cachedEntry,
              total: meta.total,
              totalExact: Boolean(meta.totalExact),
            });
          }
        });
      }
    } catch {
      if (gen === pageFetchGenRef.current && !abort.signal.aborted) {
        setClientListError({
          message: "Leads could not be loaded. Check your connection and try again.",
          code: "NETWORK",
        });
      }
    } finally {
      if (options?.showPending && gen === pageFetchGenRef.current) {
        setIsListPending(false);
      }
    }
  }

  async function goToDeskPage(nextPage: number, nextPageSize: number) {
    const safeSize = nextPageSize;
    const requestedPage = Math.max(1, Math.floor(nextPage) || 1);
    const targetPage = deskListTotalExact
      ? Math.min(requestedPage, Math.max(1, Math.ceil(deskListTotal / Math.max(1, safeSize))))
      : requestedPage;
    if (targetPage === livePage && safeSize === livePageSize) return;
    // Page size + Next/Prev: keep footer total, skip expensive exact COUNT.
    await loadDeskPage(appliedFilters, targetPage, safeSize, {
      reuseTotal: liveListTotalExact,
      showPending: true,
    });
  }

  function applyDeskGo(next: LeadDeskDateRangeValue) {
    // Assignment History is a separate server-rendered section.
    if (next.queue === "HISTORY") {
      navPush(
        hrefFor({
          queue: next.queue,
          source: next.source ?? appliedFilters.source,
          createdPreset: next.preset,
          createdFrom: next.preset === "CUSTOM" ? next.from : "",
          createdTo: next.preset === "CUSTOM" ? next.to : "",
          page: 1,
        }),
      );
        return;
      }
      setSelectedLeadIds(new Set());
    void loadDeskPage(
      {
        ...appliedFilters,
        queue: next.queue,
        source: next.source ?? "ALL",
        createdPreset: next.preset,
        createdFrom: next.preset === "CUSTOM" ? next.from : "",
        createdTo: next.preset === "CUSTOM" ? next.to : "",
      },
      1,
      livePageSize,
      { clearCache: true, showPending: true },
    );
  }

  function selectQueueBadge(queueKey: string) {
    setSelectedLeadIds(new Set());
    void loadDeskPage(
      {
        ...appliedFilters,
        queue: queueKey,
      },
      1,
      livePageSize,
      { clearCache: true, showPending: true },
    );
  }

  function onDeskTableQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    // Header sort is page-local (IssmDataTable pageLocalSort) — never hits the server.
    void query.sort;
    const nextSearch = query.search.trim();
    if (nextSearch !== (appliedFilters.search ?? "").trim()) {
      setSelectedLeadIds(new Set());
      void loadDeskPage(
        { ...appliedFilters, search: nextSearch },
        1,
        query.pageSize,
        { clearCache: true, showPending: true },
      );
      return;
    }
    // Next / Prev / pageSize — silent list fetch + URL replaceState (no RSC load).
    void goToDeskPage(query.page, query.pageSize);
  }

  const publishQueueRef = useRef(queueSync?.publish);
  useLayoutEffect(() => {
    publishQueueRef.current = queueSync?.publish;
  }, [queueSync]);

  useLayoutEffect(() => {
    if (!rememberedQueueCounts) return;
    publishQueueRef.current?.({ counts: rememberedQueueCounts, unavailable: false });
  }, []);

  // Badge KPIs follow desk filters (date/status/source/…) but ignore the active queue chip.
  const queueBadgeFilterKey = useMemo(
    () => deskFiltersCacheKey({ ...appliedFilters, queue: "ALL" }),
    [appliedFilters],
  );

  useEffect(() => {
    if (!configured || loadError || isListPending) return;
    let cancelled = false;
    void (async () => {
      const meta = await fetchLeadDeskBootstrapClient({
        ...buildDeskListInput(appliedFilters, 1, livePageSize, {
          skipAttribution: true,
          skipCount: true,
        }),
        queue: "ALL",
        countsOnly: true,
      });
      if (cancelled || !meta.ok || !meta.queueCounts || meta.queueCountsUnavailable) return;
      rememberedQueueCounts = meta.queueCounts;
      publishQueueRef.current?.({ counts: meta.queueCounts, unavailable: false });
    })();
    return () => {
      cancelled = true;
    };
    // livePageSize only affects request shape; badge totals do not depend on page size.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by queueBadgeFilterKey
  }, [configured, loadError, queueBadgeFilterKey, isListPending]);

  // Debounced mobile/search draft → silent list fetch (no RSC).
  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === (appliedFilters.search ?? "").trim()) return;
    const timer = window.setTimeout(() => {
      setSelectedLeadIds(new Set());
      void loadDeskPage(
        { ...appliedFilters, search: trimmed },
        1,
        livePageSize,
        { clearCache: true, showPending: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadDeskPage reads latest render scope
  }, [searchDraft, appliedFilters.search, livePageSize]);

  useEffect(() => {
    if (!shellBootstrapDoneRef.current) return;
    if (liveLeads.length < livePageSize) return;
    if (liveListTotalExact && livePage * livePageSize >= liveListTotal) return;
    void prefetchDeskPage(appliedFilters, livePage + 1, livePageSize, {
      total: liveListTotal,
      totalExact: liveListTotalExact,
    });
    // filterCacheKey is stable for equal filter values (avoids object-identity loops).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- appliedFilters read from latest render
  }, [filterCacheKey, livePage, livePageSize, liveLeads.length, liveListTotal, liveListTotalExact, prefetchDeskPage]);

  /**
   * Progressive client bootstrap:
   * - When SSR already shipped pages 1–2: meta-only (counts/KPIs/catalogues).
   * - When SSR shell is empty: page 1 (+ page 2) via desk-page, then meta.
   * Counts remain authoritative from meta; page windows stay cached for Next/Prev.
   */
  useEffect(() => {
    if (!configured || loadError) return;
    const shouldBootstrap = bootstrapClient || leads.length === 0;
    if (!shouldBootstrap) return;
    if (leads.length > 0 && Date.now() - deskMetaWarmedAt < 30_000) return;

    const abort = new AbortController();
    const startPage = Math.max(1, page);
    const startSize = pageSize;
    const filterKey = deskFiltersCacheKey(filters);
    const ssrRowsReady = leads.length > 0;

    // SSR already painted page 1 — seed cache, warm page 2 immediately, skip re-fetch.
    if (ssrRowsReady) {
      pageCacheRef.current.set(`${filterKey}|${startPage}|${startSize}`, {
        rows: leads,
        total,
        totalExact: listTotalExactProp,
        nextCursor: leadDeskCursorFromRows(leads),
      });
      if (warmPage2 && warmPage2.rows.length > 0) {
        pageCacheRef.current.set(
          `${filterKey}|${warmPage2.page}|${warmPage2.pageSize}`,
          {
            rows: warmPage2.rows,
            total: warmPage2.total,
            totalExact: listTotalExactProp,
            nextCursor: leadDeskCursorFromRows(warmPage2.rows),
          },
        );
      } else if (leads.length >= startSize) {
        // Fire page 2 as soon as page 1 is full and on screen (do not block meta).
        void (async () => {
          try {
            const page2 = await fetchLeadDeskPageClient(
              buildDeskListInput(filters, startPage + 1, startSize, {
                skipAttribution: true,
                skipCount: true,
              }),
              abort.signal,
            );
            if (abort.signal.aborted || !page2.ok) return;
            pageCacheRef.current.set(`${filterKey}|${page2.page}|${page2.pageSize}`, {
              rows: page2.rows,
              total: page2.total,
              totalExact: Boolean(page2.totalExact),
              nextCursor: page2.nextCursor ?? leadDeskCursorFromRows(page2.rows),
            });
          } catch {
            // Prefetch is best-effort.
          }
        })();
      }
    } else {
      void (async () => {
        setIsListPending(true);
        try {
          const page1Input = buildDeskListInput(filters, startPage, startSize, {
            skipAttribution: true,
            skipCount: true,
          });
          const page1Promise = fetchLeadDeskPageClient(page1Input, abort.signal);
          const page1 = await page1Promise;
          if (abort.signal.aborted) return;
          if (page1.ok) {
            setClientListError(null);
            setLiveLeads(page1.rows);
            setLivePage(page1.page);
            setLivePageSize(page1.pageSize);
            setLiveListTotal(page1.total);
            setLiveListTotalExact(Boolean(page1.totalExact));
            setAppliedFilters(filters);
            pageCacheRef.current.set(`${filterKey}|${page1.page}|${page1.pageSize}`, {
              rows: page1.rows,
              total: page1.total,
              totalExact: Boolean(page1.totalExact),
              nextCursor: page1.nextCursor ?? leadDeskCursorFromRows(page1.rows),
            });
          } else if (page1.code !== "ABORTED" && page1.message !== "aborted") {
            setClientListError({
              message:
                page1.message?.trim() ||
                (isLeadDeskAuthFailure(page1)
                  ? "Sign in required."
                  : "Leads could not be loaded. Check your connection and try again."),
              code: page1.code,
            });
          }
          if (!abort.signal.aborted) setIsListPending(false);

          // Fire page 2 as soon as page 1 is on screen when another page can exist.
          if (!page1.ok || page1.rows.length < startSize) return;
          const page2Promise = fetchLeadDeskPageClient(
            buildDeskListInput(filters, startPage + 1, startSize, {
              cursor: page1.nextCursor ?? leadDeskCursorFromRows(page1.rows),
              skipAttribution: true,
              skipCount: true,
            }),
            abort.signal,
          );
          const page2 = await page2Promise;
          if (abort.signal.aborted || !page2.ok) return;
          pageCacheRef.current.set(`${filterKey}|${page2.page}|${page2.pageSize}`, {
            rows: page2.rows,
            total: page2.total,
            totalExact: Boolean(page2.totalExact),
            nextCursor: page2.nextCursor ?? leadDeskCursorFromRows(page2.rows),
          });
        } catch {
          if (!abort.signal.aborted) setIsListPending(false);
        }
      })();
    }

    const runMetaBootstrap = () => {
      void (async () => {
        try {
          const meta = await fetchLeadDeskBootstrapClient(
            {
              ...buildDeskListInput(filters, startPage, startSize, {
                skipAttribution: true,
                skipCount: true,
              }),
              createMode,
              skipList: true,
              skipCounts: true,
            },
            abort.signal,
          );
          if (abort.signal.aborted) return;
          if (!meta.ok) {
            if (meta.code === "ABORTED" || meta.message === "aborted") return;
            setClientMetaError({
              message:
                meta.message?.trim() ||
                (isLeadDeskAuthFailure(meta)
                  ? "Sign in required."
                  : "Lead Desk totals and filters could not be refreshed."),
              code: meta.code,
            });
            return;
          }
          setClientMetaError(null);
          if (meta.totalExact || meta.total > 0) {
            setLiveListTotal(meta.total);
            setLiveListTotalExact(Boolean(meta.totalExact));
            deferred?.publishListTotal({
              total: meta.total,
              totalExact: Boolean(meta.totalExact),
            });
            for (const [key, cached] of pageCacheRef.current) {
              if (!key.startsWith(`${filterKey}|`)) continue;
              pageCacheRef.current.set(key, {
                ...cached,
                total: meta.total,
                totalExact: Boolean(meta.totalExact),
              });
            }
          }
          if (meta.queueCounts) {
            queueSync?.publish({
              counts: meta.queueCounts,
              unavailable: meta.queueCountsUnavailable,
            });
          }
          if (meta.catalogues) {
            deferred?.publishCatalogues(meta.catalogues);
          }
          shellBootstrapDoneRef.current = true;
          deskMetaWarmedAt = Date.now();
        } catch {
          if (!abort.signal.aborted) {
            setClientMetaError({
              message: "Lead Desk totals and filters could not be refreshed.",
              code: "NETWORK",
            });
          }
        }
      })();
    };

    // Defer KPIs/catalogues until after first paint so list rows stay interactive.
    let idleId: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const scheduleMeta = () => {
      if (typeof window !== "undefined" && "requestIdleCallback" in window) {
        idleId = window.requestIdleCallback(() => runMetaBootstrap(), { timeout: 1200 });
      } else {
        timeoutId = setTimeout(runMetaBootstrap, 0);
      }
    };
    scheduleMeta();

    return () => {
      abort.abort();
      if (idleId != null && typeof window !== "undefined" && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId != null) clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only progressive bootstrap
  }, []);

  const [syncedDeskProps, setSyncedDeskProps] = useState({
    deskId: deskId || "",
    deskData,
    deskLoadFailed,
  });
  if (
    (deskId || "") !== syncedDeskProps.deskId ||
    deskData !== syncedDeskProps.deskData ||
    deskLoadFailed !== syncedDeskProps.deskLoadFailed
  ) {
    setSyncedDeskProps({ deskId: deskId || "", deskData, deskLoadFailed });
    setLiveDeskId(deskId || "");
    setLiveDeskData(deskData);
    setLiveDeskFailed(deskLoadFailed);
  }

  function syncDeskQuery(nextDeskId: string) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (nextDeskId) url.searchParams.set("desk", nextDeskId);
    else url.searchParams.delete("desk");
    const qs = url.searchParams.toString();
    router.replace(qs ? `${url.pathname}?${qs}` : url.pathname, { scroll: false });
  }

  function closeDesk() {
    deskAbortRef.current?.abort();
    deskAbortRef.current = null;
    setLiveDeskId("");
    setLiveDeskTab("overview");
    setLiveDeskData(null);
    setLiveDeskLoading(false);
    setLiveDeskFailed(false);
    syncDeskQuery("");
  }

  function openDesk(leadId: string, options?: { tab?: "overview" | "journey" }) {
    if (!leadId) return;
    deskAbortRef.current?.abort();
    const abort = new AbortController();
    deskAbortRef.current = abort;
    setLiveDeskId(leadId);
    setLiveDeskTab(options?.tab ?? "overview");
    setLiveDeskFailed(false);
    setLiveDeskLoading(true);
    // Paint Overview instantly from the visible list row; enrich Journey/Comms after fetch.
    const listLead = liveLeads.find((row) => row.id === leadId) ?? null;
    setLiveDeskData((prev) => {
      if (prev?.lead.id === leadId) return prev;
      if (!listLead) return null;
      return {
        lead: listLead,
        followups: [],
        calls: [],
        crmEvents: [],
        assignmentEvents: [],
        communicationJobs: [],
        applicationStages: null,
        applicationNumber: null,
        applicationStatus: null,
      };
    });
    syncDeskQuery(leadId);

    void (async () => {
      const result = await fetchLeadDeskDrawerClient(leadId, abort.signal);
      if (abort.signal.aborted) return;
      if (!result.ok || !result.data) {
        // Keep seeded overview if present; only fail hard when we have nothing to show.
        if (!listLead) {
          setLiveDeskData(null);
          setLiveDeskFailed(true);
        }
        setLiveDeskLoading(false);
        return;
      }
      setLiveDeskData(result.data);
      setLiveDeskFailed(false);
      setLiveDeskLoading(false);
    })();
  }

  const toggleLead = useCallback((leadId: string) => {
    const lead = liveLeads.find((row) => row.id === leadId);
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
    setSelectedLeadMeta((prev) => {
      const next = new Map(prev);
      if (next.has(leadId)) next.delete(leadId);
      else if (lead) {
        next.set(leadId, { assignedToUserId: lead.assigned_to_user_id });
      }
      return next;
    });
  }, [liveLeads]);

  /**
   * Select the first N non-converted leads for the active filters/date range.
   * Fetches beyond the current page (chunks of 200) so "500" is not capped at page size 50.
   */
  const selectByCount = useCallback(async (count: number) => {
    const { ADMISSION_LEAD_DELETE_MAX_SELECTION } = await import(
      "@/lib/admissions/lead-deletion-limits"
    );
    const safe = Math.max(0, Math.min(Math.floor(count), ADMISSION_LEAD_DELETE_MAX_SELECTION));
    if (safe <= 0) {
      setSelectedLeadIds(new Set());
      setSelectedLeadMeta(new Map());
      return;
    }

    const ids: string[] = [];
    const meta = new Map<string, { assignedToUserId: string | null }>();
    const chunkSize = 200;
    let page = 1;
    const maxParallel = 3;

    while (ids.length < safe) {
      const remainingChunks = Math.ceil((safe - ids.length) / chunkSize);
      const batchSize = Math.min(maxParallel, remainingChunks, Math.max(1, 201 - page));
      const fetches = Array.from({ length: batchSize }, (_, index) =>
        fetchLeadDeskPageClient(
          buildDeskListInput(appliedFilters, page + index, chunkSize, {
            skipAttribution: true,
            skipCount: true,
          }),
        ),
      );
      const results = await Promise.all(fetches);
      let hitEnd = false;

      for (const result of results) {
        if (!result.ok || result.rows.length === 0) {
          hitEnd = true;
          break;
        }
        for (const row of result.rows) {
          if (row.status === "CONVERTED") continue;
          ids.push(row.id);
          meta.set(row.id, { assignedToUserId: row.assigned_to_user_id });
          if (ids.length >= safe) break;
        }
        if (ids.length >= safe) break;
        if (result.rows.length < chunkSize) {
          hitEnd = true;
          break;
        }
      }

      if (hitEnd || ids.length >= safe) break;
      page += batchSize;
      if (page > 200) break;
    }

    setSelectedLeadIds(new Set(ids.slice(0, safe)));
    setSelectedLeadMeta(meta);
  }, [appliedFilters]);

  const clearLeadSelection = useCallback(() => {
    setSelectedLeadIds(new Set());
    setSelectedLeadMeta(new Map());
  }, []);

  const refreshDeskAfterArchive = useCallback(async () => {
    clearLeadSelection();
    await loadDeskPage(appliedFilters, livePage, livePageSize, {
      clearCache: true,
      showPending: true,
    });
    try {
      const meta = await fetchLeadDeskBootstrapClient(
        buildDeskListInput(appliedFilters, livePage, livePageSize, {
          skipAttribution: true,
          skipCount: false,
        }),
      );
      if (meta.ok && meta.queueCounts) {
        queueSync?.publish({
          counts: meta.queueCounts,
          unavailable: meta.queueCountsUnavailable,
        });
      }
    } catch {
      // Queue refresh is best-effort; rows already reloaded.
    }
    // loadDeskPage reads latest render scope; listing it would churn this callback every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedFilters, clearLeadSelection, livePage, livePageSize, queueSync]);

  function handleBulkDeleteOpen() {
    if (selectedLeadIds.size === 0) return;
    setBulkDeleteOpen(true);
  }

  async function applyMobileSelectCount() {
    const raw = mobileSelectDraft.trim();
    if (!raw) {
      setMobileSelectError("Enter how many leads to select.");
      return;
    }
    if (!/^\d+$/.test(raw)) {
      setMobileSelectError("Enter a whole number only.");
      return;
    }
    const count = Number(raw);
    if (count < 1) {
      setMobileSelectError("Enter at least 1.");
      return;
    }
    if (count > deskListTotal) {
      setMobileSelectError(
        `Current filters have ${deskListTotal.toLocaleString()} lead${deskListTotal === 1 ? "" : "s"}.`,
      );
      return;
    }
    setMobileSelectPending(true);
    setMobileSelectError(null);
    try {
      await selectByCount(count);
      setMobileSelectOpen(false);
      setMobileSelectDraft("");
    } catch {
      setMobileSelectError("Could not select leads. Try again.");
    } finally {
      setMobileSelectPending(false);
    }
  }

  const quickQueues = useMemo(() => {
    const counts = effectiveQueueCounts;
    const countOf = (key: keyof LeadQueueCounts) =>
      effectiveQueueUnavailable || !counts ? null : (counts[key] ?? 0);
    const allLabel = canManageLeadOps ? "All" : "My Assigned Leads";
    const entries: Array<{ key: string; label: string; count?: number | null }> = [
      { key: "ALL", label: allLabel, count: countOf("ALL") },
    ];
    if (canViewUnassignedLeads) {
      entries.push({
        key: "UNASSIGNED",
        label: "Unassigned Leads",
        count: countOf("UNASSIGNED"),
      });
    }
    if (canManageLeadOps) {
      entries.push({
        key: "ASSIGNED",
        label: "Assigned Leads",
        count: countOf("ASSIGNED"),
      });
    }
    entries.push({ key: "MY", label: "My Leads", count: countOf("MY") });
    entries.push({
        key: "NEEDS_FOLLOW_UP",
        label: "Needs Follow-up",
      count: countOf("NEEDS_FOLLOW_UP"),
    });
    entries.push({
        key: "OVERDUE",
        label: "Overdue",
      count: countOf("OVERDUE"),
    });
    entries.push({
        key: "CONVERTED",
        label: "Converted",
      count: countOf("CONVERTED"),
    });
    if (canManageLeadOps) {
      entries.push({ key: "HISTORY", label: "Assignment History" });
    }
    return entries;
  }, [
    canManageLeadOps,
    canViewUnassignedLeads,
    effectiveQueueCounts,
    effectiveQueueUnavailable,
  ]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<typeof filters> }> = [];
    if (
      appliedFilters.queue &&
      appliedFilters.queue !== "ALL" &&
      appliedFilters.queue !== "MY" &&
      appliedFilters.queue !== "UNASSIGNED" &&
      appliedFilters.queue !== "ASSIGNED" &&
      appliedFilters.queue !== "HISTORY"
    ) {
      const queueLabels: Record<string, string> = {
        NEEDS_FOLLOW_UP: "Needs Follow-up",
        OVERDUE: "Overdue",
        QUALIFIED: "Qualified",
        CONVERTED: "Converted",
      };
      chips.push({
        key: "queue",
        label: queueLabels[appliedFilters.queue] ?? appliedFilters.queue,
        clear: { queue: "ALL" },
      });
    }
    if (appliedFilters.status && appliedFilters.status !== "ALL") {
      const statusParts = appliedFilters.status.split(",").map((value) => value.trim()).filter(Boolean);
      chips.push({
        key: "status",
        label:
          statusParts.length > 1
            ? `Status: ${statusParts.length} selected`
            : `Status: ${ADMISSION_LEAD_STATUS_LABELS[appliedFilters.status as keyof typeof ADMISSION_LEAD_STATUS_LABELS] ?? appliedFilters.status}`,
        clear: { status: "ALL" },
      });
    }
    if (appliedFilters.source && appliedFilters.source !== "ALL") {
      const sourceParts = appliedFilters.source
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const firstSourceCode = (sourceParts[0] ?? appliedFilters.source).trim();
      const matchedSource = filterSources.find(
        (s) => s.code.toUpperCase() === firstSourceCode.toUpperCase(),
      );
      const sourceLabel =
        sourceParts.length > 1
          ? `${sourceParts.length} selected`
          : sourceParts[0] === "NONE" || sourceParts[0] === "UNASSIGNED"
            ? "Unassigned source"
            : matchedSource?.name ?? admissionLeadSourceLabel(firstSourceCode);
      chips.push({
        key: "source",
        label: `Source: ${sourceLabel}`,
        clear: { source: "ALL" },
      });
    }
    if (appliedFilters.closingSource && appliedFilters.closingSource !== "ALL") {
      chips.push({
        key: "closingSource",
        label: `Closing: ${admissionLeadSourceLabel(appliedFilters.closingSource)}`,
        clear: { closingSource: "ALL" },
      });
    }
    if (appliedFilters.journey && appliedFilters.journey !== "ALL") {
      chips.push({
        key: "journey",
        label: `Journey: ${appliedFilters.journey === "HAS_APPLICATION" ? "Application" : "Not Applied"}`,
        clear: { journey: "ALL" },
      });
    }
    if (appliedFilters.activityPreset && appliedFilters.activityPreset !== "ALL") {
      chips.push({
        key: "activityPreset",
        label: `Last activity: ${ADMISSION_DATE_RANGE_PRESET_LABELS[appliedFilters.activityPreset as keyof typeof ADMISSION_DATE_RANGE_PRESET_LABELS] ?? appliedFilters.activityPreset}`,
        clear: { activityPreset: "ALL", activityFrom: "", activityTo: "" },
      });
    }
    if (appliedFilters.followUpPreset && appliedFilters.followUpPreset !== "ALL") {
      chips.push({
        key: "followUpPreset",
        label: `Next follow-up: ${ADMISSION_DATE_RANGE_PRESET_LABELS[appliedFilters.followUpPreset as keyof typeof ADMISSION_DATE_RANGE_PRESET_LABELS] ?? appliedFilters.followUpPreset}`,
        clear: { followUpPreset: "ALL", followUpFrom: "", followUpTo: "" },
      });
    }
    if (appliedFilters.campaign) {
      chips.push({
        key: "campaign",
        label: `Campaign: ${appliedFilters.campaign}`,
        clear: { campaign: "" },
      });
    }
    if (appliedFilters.programmeId) {
      const programme = programmes.find((p) => p.id === appliedFilters.programmeId);
      chips.push({
        key: "programmeId",
        label: `Programme: ${programme?.code ?? "Selected"}`,
        clear: { programmeId: "" },
      });
    }
    if (canManageLeadOps && appliedFilters.createdByUserId) {
      const staff = staffOptions.find((s) => s.id === appliedFilters.createdByUserId);
      chips.push({
        key: "createdByUserId",
        label: `Added by: ${staff?.full_name ?? "Selected"}`,
        clear: { createdByUserId: "" },
      });
    }
    if (canManageLeadOps && appliedFilters.assignedToUserId) {
      const staff = staffOptions.find((s) => s.id === appliedFilters.assignedToUserId);
      chips.push({
        key: "assignedToUserId",
        label: `Assigned: ${staff?.full_name ?? "Selected"}`,
        clear: { assignedToUserId: "" },
      });
    }
    if (appliedFilters.vendor && appliedFilters.vendor !== "ALL") {
      chips.push({
        key: "vendor",
        label: `Vendor: ${admissionLeadSourceLabel(appliedFilters.vendor)}`,
        clear: { vendor: "ALL" },
      });
    }
    if (appliedFilters.creationMethod && appliedFilters.creationMethod !== "ALL") {
      const methodParts = appliedFilters.creationMethod
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      chips.push({
        key: "creationMethod",
        label:
          methodParts.length > 1
            ? `Method: ${methodParts.length} selected`
            : `Method: ${LEAD_CREATION_METHOD_LABELS[appliedFilters.creationMethod as LeadCreationMethodCode] ?? appliedFilters.creationMethod}`,
        clear: { creationMethod: "ALL" },
      });
    }
    if (appliedFilters.importPreset && appliedFilters.importPreset !== "ALL") {
      chips.push({
        key: "importPreset",
        label: `Import: ${ADMISSION_DATE_RANGE_PRESET_LABELS[appliedFilters.importPreset as keyof typeof ADMISSION_DATE_RANGE_PRESET_LABELS] ?? appliedFilters.importPreset}`,
        clear: { importPreset: "ALL", importFrom: "", importTo: "" },
      });
    }
    if (appliedFilters.importBatchId) {
      const batch = importBatches.find((item) => item.value === appliedFilters.importBatchId);
      chips.push({
        key: "importBatchId",
        label: `Bulk Import: ${batch?.label ?? "Selected batch"}`,
        clear: { importBatchId: "" },
      });
    }
    if (appliedFilters.followUpDue && appliedFilters.followUpDue !== "ALL") {
      chips.push({
        key: "followUpDue",
        label: `Follow-up: ${appliedFilters.followUpDue}`,
        clear: { followUpDue: "ALL" },
      });
    }
    return chips;
  }, [appliedFilters, canManageLeadOps, filterSources, importBatches, programmes, staffOptions]);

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
      {/* Streamed exact total + catalogues (Suspense) — null publishers until ready. */}
      {deferredSlot}
      {/* Lead Command Desk — retained synonym for tests/docs; visible title is Lead Desk */}
      <span className="sr-only">Lead Command Desk</span>
      <LeadDeskSubnav
        canManageLeadOps={canManageLeadOps}
        canBulkImportLeads={canBulkImportLeads || canManageLeadOps}
        canManageLeads={canManageLeads}
        onAddLead={() => {
          // Local state only — avoid router.replace(?create=1) racing Escape / filter clicks.
          setCreateOpen(true);
        }}
      />
      <AdmissionsPageHeader
        title="Lead Desk"
        className="relative mb-3 border-b-0 pb-0 [&_h1]:w-full [&_h1]:text-center [&_h1]:text-[18px] [&_h1]:font-bold [&_h1]:leading-snug [&_h1]:text-[#111827] sm:[&_h1]:text-[19px] [&>div:first-child]:w-full [&>div:last-child]:static [&>div:last-child]:mt-2 [&>div:last-child]:flex [&>div:last-child]:justify-end sm:[&>div:last-child]:absolute sm:[&>div:last-child]:right-0 sm:[&>div:last-child]:top-0 sm:[&>div:last-child]:mt-0"
        actions={
          <AdmissionsBackButton
            label="Back To previous page"
            compactOnMobile={false}
            className="border-0 bg-transparent px-2 font-medium text-[var(--issm-ink)] shadow-none hover:border-transparent hover:bg-transparent hover:opacity-80 [&_svg]:text-[#c93656]"
          />
        }
      />

      <LeadDeskDateRangeBar
        timeZone={timeZone}
        busy={isBusy}
        queueOptions={quickQueues}
        showSource
        sourceOptions={[
          { value: "NONE", label: "Unassigned source" },
          ...(filterSources.length > 0
            ? filterSources.map((source) => ({
                value: source.code,
                label: source.name,
              }))
            : ADMISSION_LEAD_SOURCES.map((code) => ({
                value: code,
                label: ADMISSION_LEAD_SOURCE_LABELS[code],
              }))),
        ]}
        value={{
          preset: (appliedFilters.createdPreset || "LAST_30_DAYS") as AdmissionDateRangePreset,
          from: appliedFilters.createdFrom || "",
          to: appliedFilters.createdTo || "",
          queue: appliedFilters.queue || "ALL",
          // Toolbar Source is single-select; multi-select CSV stays in the filter sheet.
          source: appliedFilters.source.includes(",")
            ? "ALL"
            : appliedFilters.source || "ALL",
        }}
        onGo={applyDeskGo}
        filtersSlot={
          <AdmissionsFilterTrigger
            count={activeFilterChips.length}
            open={filtersOpen}
            onClick={() => setFiltersOpen(true)}
            className="h-10 rounded-[2px]"
          />
        }
      />

      {liveDeskId && liveDeskFailed ? (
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
                onClick={() => openDesk(liveDeskId)}
              >
                Retry desk
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={`/admissions/leads/${liveDeskId}`}>Open full lead</Link>
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={closeDesk}>
                Dismiss
              </Button>
            </>
          }
        />
      ) : null}
      <AdmissionsLeadWorkspaceDrawer
        key={`${liveDeskId}:${liveDeskTab}`}
        data={liveDeskData}
        loading={liveDeskLoading}
        onClose={closeDesk}
        timeZone={timeZone}
        initialTab={liveDeskTab}
      />

      <AdmissionsLeadsFilterPanel
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        applied={leadDeskDraftFromFilters({
          status: appliedFilters.status,
          source: appliedFilters.source,
          closingSource: appliedFilters.closingSource,
          assignedToUserId: appliedFilters.assignedToUserId,
          programmeId: appliedFilters.programmeId,
          followUpDue: appliedFilters.followUpDue,
          journey: appliedFilters.journey,
          campaign: appliedFilters.campaign,
          createdPreset: appliedFilters.createdPreset,
          createdFrom: appliedFilters.createdFrom,
          createdTo: appliedFilters.createdTo,
          activityPreset: appliedFilters.activityPreset,
          activityFrom: appliedFilters.activityFrom,
          activityTo: appliedFilters.activityTo,
          followUpPreset: appliedFilters.followUpPreset,
          followUpFrom: appliedFilters.followUpFrom,
          followUpTo: appliedFilters.followUpTo,
          createdByUserId: appliedFilters.createdByUserId,
          vendor: appliedFilters.vendor,
          creationMethod: appliedFilters.creationMethod,
          importPreset: appliedFilters.importPreset,
          importFrom: appliedFilters.importFrom,
          importTo: appliedFilters.importTo,
          importBatchId: appliedFilters.importBatchId ?? "",
        })}
        activeSources={activeSources}
        filterSources={filterSources}
        importBatches={importBatches}
        staffOptions={canManageLeadOps ? staffOptions : []}
        programmes={programmes}
        showStaffAssignmentFilter={canManageLeadOps}
        onReset={() => {
          setFiltersOpen(false);
          setSelectedLeadIds(new Set());
          void loadDeskPage(
            {
              ...appliedFilters,
              search: "",
              status: "ALL",
              source: "ALL",
              closingSource: "ALL",
              assignedToUserId: "",
              programmeId: "",
              followUpDue: "ALL",
              journey: "ALL",
              campaign: "",
              createdPreset: "LAST_30_DAYS",
              createdFrom: "",
              createdTo: "",
              activityPreset: "ALL",
              activityFrom: "",
              activityTo: "",
              followUpPreset: "ALL",
              followUpFrom: "",
              followUpTo: "",
              createdByUserId: "",
              vendor: "ALL",
              creationMethod: "ALL",
              importPreset: "ALL",
              importFrom: "",
              importTo: "",
              importBatchId: "",
              ids: "",
              queue: appliedFilters.queue === "HISTORY" ? "ALL" : appliedFilters.queue,
            },
            1,
            livePageSize,
            { clearCache: true, showPending: true },
          );
        }}
        onApply={(draft: LeadDeskFilterDraft) => {
          setFiltersOpen(false);
          setSelectedLeadIds(new Set());
          void loadDeskPage(
            {
              ...appliedFilters,
              ...draft,
              // Leaving a notification focus set after Apply would hide unrelated leads.
              ids: "",
            },
            1,
            livePageSize,
            { clearCache: true, showPending: true },
          );
        }}
      />

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before managing leads."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState
          title={ssrAuthFailure ? "Sign in required" : "Unable to load leads"}
          description={
            loadError.trim() ||
            "Leads could not be loaded. Check your connection and try again."
          }
          signInHref={ssrAuthFailure ? admissionsSignInHref : null}
          onRetry={
            ssrAuthFailure
              ? undefined
              : () => {
            // Hard refresh the RSC payload so Retry never reuses a failed render.
            router.refresh();
                }
          }
          retryLabel="Retry"
        />
      ) : null}
      {!loadError && clientListError ? (
        <AdmissionsErrorState
          title={
            isLeadDeskAuthFailure(clientListError) ? "Sign in required" : "Unable to load leads"
          }
          description={clientListError.message}
          signInHref={
            isLeadDeskAuthFailure(clientListError) ? admissionsSignInHref : null
          }
          onRetry={
            isLeadDeskAuthFailure(clientListError)
              ? undefined
              : () => {
                  void loadDeskPage(appliedFilters, livePage, livePageSize, {
                    clearCache: true,
                    showPending: true,
                  });
                }
          }
          retryLabel="Retry"
        />
      ) : null}
      {!loadError && !clientListError && clientMetaError ? (
        <AdmissionsErrorState
          title={
            isLeadDeskAuthFailure(clientMetaError)
              ? "Sign in required"
              : "Lead Desk totals could not refresh"
          }
          description={clientMetaError.message}
          signInHref={
            isLeadDeskAuthFailure(clientMetaError) ? admissionsSignInHref : null
          }
          onRetry={
            isLeadDeskAuthFailure(clientMetaError)
              ? undefined
              : () => {
                  setClientMetaError(null);
                  void (async () => {
                    const meta = await fetchLeadDeskBootstrapClient({
                      ...buildDeskListInput(appliedFilters, livePage, livePageSize, {
                        skipAttribution: true,
                        skipCount: false,
                      }),
                      createMode,
                      skipList: true,
                    });
                    if (!meta.ok) {
                      setClientMetaError({
                        message:
                          meta.message?.trim() ||
                          "Lead Desk totals and filters could not be refreshed.",
                        code: meta.code,
                      });
                      return;
                    }
                    if (meta.totalExact || meta.total > 0) {
                      setLiveListTotal(meta.total);
                      setLiveListTotalExact(Boolean(meta.totalExact));
                      deferred?.publishListTotal({
                        total: meta.total,
                        totalExact: Boolean(meta.totalExact),
                      });
                    }
                    if (meta.queueCounts) {
                      queueSync?.publish({
                        counts: meta.queueCounts,
                        unavailable: meta.queueCountsUnavailable,
                      });
                    }
                    if (meta.catalogues) {
                      deferred?.publishCatalogues(meta.catalogues);
                    }
                  })();
                }
          }
          retryLabel="Retry"
        />
      ) : null}
      {!loadError && !clientListError && secondaryError ? (
        <AdmissionsErrorState
          title="Some lead filters could not be loaded"
          description={secondaryError}
          onRetry={() => router.refresh()}
          retryLabel="Retry"
          />
        ) : null}

      {canSelectLeads && selectedLeadIds.size > 0 ? (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--issm-brand)]/30 bg-[var(--issm-surface)] px-3 py-2.5 shadow-lg">
          <div>
            <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">
              {selectedLeadIds.size} lead{selectedLeadIds.size === 1 ? "" : "s"} selected
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canAssignLeads ? (
              (() => {
                const selectedIds = Array.from(selectedLeadIds);
                const unassignedIds = selectedIds.filter((id) => {
                  const meta = selectedLeadMeta.get(id);
                  if (meta) return !meta.assignedToUserId;
                  const row = liveLeads.find((lead) => lead.id === id);
                  return row ? !row.assigned_to_user_id : true;
                });
                const assignedIds = selectedIds.filter((id) => {
                  const meta = selectedLeadMeta.get(id);
                  if (meta) return Boolean(meta.assignedToUserId);
                  const row = liveLeads.find((lead) => lead.id === id);
                  return row ? Boolean(row.assigned_to_user_id) : false;
                });
                const isMixed = unassignedIds.length > 0 && assignedIds.length > 0;

                if (isMixed) {
                  return (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setAssignTarget({
                            mode: "bulk",
                            leadIds: unassignedIds,
                            unassignedCount: unassignedIds.length,
                            assignedCount: 0,
                            operationType: "assign",
                          });
                        }}
                      >
                        Assign {unassignedIds.length} Unassigned
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setAssignTarget({
                            mode: "bulk",
                            leadIds: assignedIds,
                            unassignedCount: 0,
                            assignedCount: assignedIds.length,
                            operationType: "reassign",
                          });
                        }}
                      >
                        Reassign {assignedIds.length} Assigned
                      </Button>
                    </div>
                  );
                }

                if (assignedIds.length > 0) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setAssignTarget({
                          mode: "bulk",
                          leadIds: assignedIds,
                          unassignedCount: 0,
                          assignedCount: assignedIds.length,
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
                        leadIds: unassignedIds,
                        unassignedCount: unassignedIds.length,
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
                onClick={handleBulkDeleteOpen}
                aria-label="Delete selected leads"
              >
                Delete
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={clearLeadSelection}
            >
              Clear Selection
            </Button>
          </div>
        </div>
      ) : null}

      {appliedFilters.queue === "HISTORY" ? (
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
          className={cn("transition-opacity duration-150", isBusy && "opacity-60")}
        >
        <div className="mb-3 flex justify-start" data-testid="lead-desk-queue-badges">
          {queueSummarySlot ?? (
            <LeadQueueSummaryCards
              queueCounts={
                effectiveQueueCounts ?? {
                  ALL: 0,
                  MY: 0,
                  UNASSIGNED: 0,
                  ASSIGNED: 0,
                  NEEDS_FOLLOW_UP: 0,
                  OVERDUE: 0,
                  QUALIFIED: 0,
                  CONVERTED: 0,
                }
              }
              queueCountsUnavailable={effectiveQueueUnavailable}
              activeQueue={appliedFilters.queue}
              filtersActive={hasExtraLeadFilters}
              onQueueSelect={selectQueueBadge}
              searchParams={{
                ...(appliedFilters.search ? { q: appliedFilters.search } : {}),
                ...(appliedFilters.status && appliedFilters.status !== "ALL"
                  ? { status: appliedFilters.status }
                  : {}),
                ...(appliedFilters.source && appliedFilters.source !== "ALL"
                  ? { source: appliedFilters.source }
                  : {}),
                createdPreset: appliedFilters.createdPreset || "LAST_30_DAYS",
                ...(appliedFilters.createdFrom
                  ? { createdFrom: appliedFilters.createdFrom }
                  : {}),
                ...(appliedFilters.createdTo ? { createdTo: appliedFilters.createdTo } : {}),
              }}
            />
          )}
        </div>
        {/* Failed loads must never paint as a successful zero-record empty state.
            Keep the DataTable mounted when search/filters yield zero so toolbar
            search, page size, and pagination stay available. */}
        {loadError ? null : isBusy && liveLeads.length === 0 ? (
          <AdmissionsLoadingState
            label="Loading leads…"
            className="min-h-[22rem]"
          />
        ) : liveLeads.length === 0 && !hasActiveLeadFilters ? (
          <AdmissionsEmptyState
            title="No leads yet"
            description={
              canManageLeads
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
            <div className="hidden min-[1025px]:block">
              <LeadDeskDataTable
                leads={liveLeads}
                total={deskListTotal}
                totalExact={deskListTotalExact}
                page={livePage}
                pageSize={livePageSize}
                search={appliedFilters.search}
                sortParam={appliedFilters.sort}
                pending={isBusy && liveLeads.length > 0}
                deskId={liveDeskId}
                timeZone={timeZone}
                canSelectLeads={canSelectLeads}
                canAssignLeads={canAssignLeads}
                canManageLeads={canManageLeads}
                canManageLeadSources={canManageLeadSources}
                institutionId={institutionId}
                selectedLeadIds={selectedLeadIds}
                sourceExtrasByLeadId={sourceExtrasByLeadId}
                activeSources={activeSources}
                sourceOverrides={sourceOverrides}
                onPrimarySourceChanged={(payload) => {
                  setSourceOverrides((prev) => ({
                    ...prev,
                    [payload.leadId]: {
                      sourceId: payload.sourceId,
                      sourceName: payload.sourceName,
                    },
                  }));
                  setLiveLeads((prev) =>
                    prev.map((row) =>
                      row.id === payload.leadId
                        ? {
                            ...row,
                            primary_source_id: payload.sourceId,
                            primary_source_name: payload.sourceName,
                          }
                        : row,
                    ),
                  );
                  router.refresh();
                }}
                onToggleLead={toggleLead}
                onSelectByCount={selectByCount}
                onClearSelection={clearLeadSelection}
                onOpenDesk={openDesk}
                onAssign={(input) =>
                                setAssignTarget({
                                  mode: "single",
                    leadId: input.leadId,
                    leadLabel: input.leadLabel,
                    currentOwnerId: input.currentOwnerId,
                    currentOwnerName: input.currentOwnerName,
                  })
                }
                onCallInitiated={handleCallInitiated}
                onWhatsAppCompose={handleOpenWhatsAppComposer}
                onArchived={refreshDeskAfterArchive}
                onQueryChange={onDeskTableQueryChange}
              />
            </div>

            {/* Mobile / tablet: page size + search + select-by-count (DataTable is desktop-only) */}
            <div className="mb-3 space-y-2 min-[1025px]:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="Rows per page"
                  className="h-9 min-w-[5.5rem] rounded-[2px] border border-[var(--issm-line)] bg-white px-2 text-sm"
                  value={livePageSize}
                  disabled={isBusy}
                  onChange={(event) => {
                    void goToDeskPage(1, Number(event.target.value));
                  }}
                >
                  {LEAD_DESK_PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
                <input
                  type="search"
                  value={searchDraft}
                  placeholder="Search name, mobile, lead ID…"
                  autoComplete="off"
                  aria-label="Search leads"
                  disabled={isBusy}
                  className="h-9 min-w-[12rem] flex-1 rounded-[2px] border border-[var(--issm-line)] bg-white px-2 text-sm"
                  onChange={(event) => setSearchDraft(event.target.value)}
                />
                {canSelectLeads ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={mobileSelectOpen ? "outline" : "default"}
                    className="h-9 shrink-0 rounded-[2px] px-3 text-[12px] font-semibold"
                    disabled={isBusy || mobileSelectPending}
                    aria-expanded={mobileSelectOpen}
                    aria-controls="lead-desk-mobile-select-panel"
                    data-testid="lead-desk-mobile-select"
                    onClick={() => {
                      if (mobileSelectOpen) {
                        setMobileSelectOpen(false);
                        return;
                      }
                      setMobileSelectDraft(
                        selectedLeadIds.size > 0 ? String(selectedLeadIds.size) : "",
                      );
                      setMobileSelectError(null);
                      setMobileSelectOpen(true);
                    }}
                  >
                    Select
                  </Button>
                ) : null}
              </div>
              {canSelectLeads && mobileSelectOpen ? (
                <div
                  id="lead-desk-mobile-select-panel"
                  role="dialog"
                  aria-label="Select leads by count"
                  className="rounded-[2px] border border-[var(--issm-line)] bg-white p-3 shadow-sm"
                  data-testid="lead-desk-mobile-select-panel"
                >
                  <label
                    htmlFor="lead-desk-mobile-select-count"
                    className="block text-[11px] font-semibold text-[var(--issm-ink)]"
                  >
                    How many leads to select?
                  </label>
                  <input
                    id="lead-desk-mobile-select-count"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={mobileSelectDraft}
                    placeholder={`1–${deskListTotal || liveLeads.length}`}
                    aria-invalid={Boolean(mobileSelectError)}
                    disabled={mobileSelectPending}
                    className="mt-1.5 h-9 w-full rounded-[2px] border border-[var(--issm-line)] px-2 text-[13px] outline-none focus:border-[var(--issm-brand)]"
                    data-testid="lead-desk-mobile-select-count"
                    onChange={(event) => {
                      setMobileSelectDraft(event.target.value.replace(/[^\d]/g, ""));
                      setMobileSelectError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void applyMobileSelectCount();
                      }
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setMobileSelectOpen(false);
                      }
                    }}
                  />
                  <p className="mt-1 text-[10px] text-[var(--issm-muted)]">
                    Current filters have {deskListTotal.toLocaleString()} lead
                    {deskListTotal === 1 ? "" : "s"}.
                  </p>
                  {mobileSelectError ? (
                    <p
                      className="mt-1 text-[11px] font-semibold text-[var(--issm-danger)]"
                      role="alert"
                    >
                      {mobileSelectError}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 rounded-[2px]"
                      loading={mobileSelectPending}
                      loadingLabel="Selecting…"
                      onClick={() => void applyMobileSelectCount()}
                    >
                      Apply
                    </Button>
                    {selectedLeadIds.size > 0 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                        className="h-8 rounded-[2px]"
                        disabled={mobileSelectPending}
                        onClick={() => {
                          clearLeadSelection();
                          setMobileSelectOpen(false);
                        }}
                      >
                        Clear
                              </Button>
                            ) : null}
                          </div>
                </div>
              ) : null}
            </div>

            {/* Mobile / tablet cards — dedicated CRM cards, not a compressed table */}
            <div className="space-y-3 min-[1025px]:hidden">
              {liveLeads.length === 0 ? (
                <AdmissionsEmptyState
                  title="No leads match these filters"
                  description="Adjust search or filters to see leads."
                />
              ) : null}
              {liveLeads.map((lead) => {
                const name = admissionLeadDisplayName(lead);
                const fu = followUpLabel(lead.next_follow_up_at, timeZone);
                const journey = leadListJourney(lead);
                const sourceOverride = sourceOverrides[lead.id];
                const sourceView = formatLeadListSource(
                  sourceOverride?.sourceName ?? leadListSourceName(lead),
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
                        <div className="min-w-0 space-y-0.5">
                          <button
                            type="button"
                            className="block w-full space-y-0.5 text-left"
                            onClick={() => openDesk(lead.id)}
                            aria-label={`Open lead ${lead.lead_number || name}`}
                          >
                            <span className="block whitespace-nowrap text-[12px] leading-snug">
                              <span className="font-medium text-[var(--issm-muted)]">ID : </span>
                              <span className="font-mono text-[11px] font-semibold text-[var(--issm-brand)]">
                                {(lead.lead_number ?? "").trim()}
                              </span>
                            </span>
                            <span className="block text-[12px] leading-snug">
                              <span className="font-medium text-[var(--issm-muted)]">Name : </span>
                              <span className="text-[15px] font-semibold text-[var(--issm-ink)]">
                            {name}
                              </span>
                            </span>
                          </button>
                          <MobileLeadMobNoRow mobile={lead.mobile ?? ""} />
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
                      ) : null}
                      <p
                        className="m-0 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--issm-muted)]"
                        title={sourceView.title}
                      >
                        <span>
                          Source: {sourceView.primary}
                        {sourceView.badge ? ` ${sourceView.badge}` : ""}
                        </span>
                        {canManageLeadSources ? (
                          <ChangePrimarySourceEditor
                            leadId={lead.id}
                            institutionId={institutionId}
                            sources={activeSources}
                            currentSourceId={
                              sourceOverride?.sourceId ?? lead.primary_source_id ?? ""
                            }
                            currentLabel={sourceView.primary}
                            compact
                            refreshOnSuccess={false}
                            onSuccess={(payload) => {
                              setSourceOverrides((prev) => ({
                                ...prev,
                                [payload.leadId]: {
                                  sourceId: payload.sourceId,
                                  sourceName: payload.sourceName,
                                },
                              }));
                              setLiveLeads((prev) =>
                                prev.map((row) =>
                                  row.id === payload.leadId
                                    ? {
                                        ...row,
                                        primary_source_id: payload.sourceId,
                                        primary_source_name: payload.sourceName,
                                      }
                                    : row,
                                ),
                              );
                              router.refresh();
                            }}
                          />
                        ) : null}
                      </p>
                      <p className="m-0 text-[12px] text-[var(--issm-muted)]">
                        Added by: {lead.added_by_label ?? ""}
                      </p>
                      <p className="m-0 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--issm-muted)]">
                        <span>
                        Assigned:{" "}
                        {lead.assigned_to_name ?? (
                          <span className="font-semibold text-[var(--issm-amber)]">Unassigned</span>
                        )}
                        </span>
                        {canAssignLeads && lead.status !== "CONVERTED" ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--issm-brand)] hover:bg-[var(--issm-brand-soft)]"
                            onClick={() =>
                              setAssignTarget({
                                mode: "single",
                                leadId: lead.id,
                                leadLabel: `${name} · ${lead.lead_number}`,
                                currentOwnerId: lead.assigned_to_user_id,
                                currentOwnerName: lead.assigned_to_name,
                              })
                            }
                            aria-label={lead.assigned_to_name ? "Reassign lead" : "Assign lead"}
                          >
                            <Pencil
                              className="h-3.5 w-3.5 fill-[var(--issm-brand)] stroke-[var(--issm-brand)]"
                              aria-hidden
                            />
                            {lead.assigned_to_name ? "Reassign" : "Assign"}
                          </button>
                        ) : null}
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
                      <button
                        type="button"
                        className="inline-flex cursor-pointer rounded-[2px] no-underline"
                        title="Open lead journey"
                        aria-label={`Open journey for ${lead.lead_number || name}`}
                        onClick={() => openDesk(lead.id, { tab: "journey" })}
                      >
                        <AdmissionsStatusBadge label={journey.label} tone={journey.tone} />
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--issm-line)] pt-3">
                      <LeadDeskRowActions
                        leadId={lead.id}
                        leadLabel={`${name} · ${lead.lead_number}`}
                        institutionId={institutionId}
                        mobile={lead.mobile}
                        status={lead.status}
                        canManageLeads={canManageLeads}
                        convertedApplicationId={lead.converted_application_id}
                        timeZone={timeZone}
                        callSummary={lead.call_summary ?? null}
                        whatsappSummary={lead.whatsapp_summary ?? null}
                        onCallInitiated={handleCallInitiated}
                        onWhatsAppCompose={() => handleOpenWhatsAppComposer(lead)}
                        onArchived={refreshDeskAfterArchive}
                      />
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3 min-[1025px]:hidden">
              <p className="m-0 text-[11px] text-[var(--issm-muted)]">
                {mobilePageMeta.total === 0
                  ? "Showing 0 entries"
                  : `Showing ${mobilePageMeta.from} to ${mobilePageMeta.to} of ${mobilePageMeta.total} entries`}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!mobilePageNav.canGoPrev}
                  onClick={() => {
                    void goToDeskPage(Math.max(1, mobilePageMeta.page - 1), livePageSize);
                  }}
                >
                  Previous
                </Button>
                <span className="text-[11px] text-[var(--issm-muted)]">
                  Page {mobilePageMeta.page}
                  {mobilePageNav.serverHasMore ? "+" : ` of ${mobilePageMeta.totalPages}`}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!mobilePageNav.canGoNext}
                  onClick={() => {
                    void goToDeskPage(mobilePageNav.nextPageTarget, livePageSize);
                  }}
                >
                  Next
                </Button>
        </div>
            </div>
          </>
        )}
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
          initialDraftMobile={draftMobile}
          initialDraftEmail={draftEmail}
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
        onOpenWhatsApp={(payload) => {
          if (!composeLead) return;
          return persistWhatsAppAction(composeLead, "WHATSAPP_OPENED", payload);
        }}
        onSaveDraft={(payload) => {
          if (!composeLead) return;
          return persistWhatsAppAction(composeLead, "WHATSAPP_COMPOSED", payload);
        }}
        onConfirmSent={(payload) => {
          if (!composeLead) return;
          return persistWhatsAppAction(composeLead, "WHATSAPP_SENT_MANUAL", payload);
        }}
      />

      {composeLead && canSendStudentRecordEmail ? (
        <StudentEmailComposer
          key={`lead-email-${composeLead.id}`}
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
      <LeadListPostCallHost
        onSaved={(result) => {
          if (result.leadStatus || result.callOutcome || result.callSummary) {
            updateLeadRowCommunication(result.leadId, {
              ...(result.leadStatus ? { status: result.leadStatus } : null),
              ...(result.callOutcome ? { last_call_outcome: result.callOutcome } : null),
              ...(result.callSummary ? { call_summary: result.callSummary } : null),
            });
          }
        }}
      />

      <LeadDeleteDialog
        open={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        institutionId={institutionId}
        mode="bulk"
        leadIds={Array.from(selectedLeadIds)}
        leadLabel={`${selectedLeadIds.size} selected lead${selectedLeadIds.size === 1 ? "" : "s"}`}
        onSuccess={(message) => {
          setSelectedLeadIds(new Set());
          setSelectedLeadMeta(new Map());
          setBulkDeleteOpen(false);
          report({ ok: true, message });
          void refreshDeskAfterArchive();
        }}
      />
    </div>
  );
}
