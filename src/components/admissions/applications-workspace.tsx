"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Filter, Inbox, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { searchApplicantsAction } from "@/server/actions/admissions-applications";
import {
  createManualApplicationIntakeAction,
  type AdmissionsIntakeActionResult,
} from "@/server/actions/admissions-application-intake";
import { enrichApplicationsJourneyAction } from "@/server/actions/admissions-applications-journey-enrich";
import { loadApplicationsOperationsAnalyticsAction } from "@/server/actions/admissions-applications-analytics";
import { loadApplicationsFilterChromeAction } from "@/server/actions/admissions-applications-filter-chrome";
import {
  ADMISSION_BUSINESS_ROUND_LABELS,
  ADMISSION_BUSINESS_ROUNDS,
  BUSINESS_ROUND_STATUS_FILTERS,
  appendScopeToHref,
  type AdmissionBusinessRoundId,
  type AdmissionsPopulationScope,
  type BusinessFunnelStage,
  type BusinessQueueStageKey,
  type SeatCapacityHealth,
} from "@/lib/admissions/business-journey";
import {
  AdmissionsBackButton,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsModal,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForApplicationStatus,
} from "@/components/admissions/ui";
import { AdmissionsDatePicker } from "@/components/admissions/ui/date-picker";
import {
  LeadDeskDateRangeBar,
  type LeadDeskDateRangeValue,
} from "@/components/admissions/lead-desk-date-range-bar";
import { fetchApplicationsPageClient } from "@/lib/admissions/applications-page-client";
import type { AdmissionDateRangePreset } from "@/lib/admissions/date-range-presets";
import { formatAdmissionDate } from "@/lib/admissions/display-datetime";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import { cn } from "@/lib/utils";
import {
  ADMISSION_APPLICATION_STATUS_LABELS,
  ADMISSION_APPLICATION_STATUSES,
  admissionApplicantDisplayName,
  type AdmissionApplicant,
  type AdmissionApplicationListItem,
  type AdmissionApplicationStatus,
  type AdmissionCycle,
  type AdmissionIntake,
} from "@/types/admissions";

/** Client-safe mirror of BusinessJourneyDashboardAnalytics (server module is server-only). */
type ApplicationsOperationsAnalytics = {
  overview: {
    totalLeads: number;
    applications: number;
    inAdmissionRounds: number;
    activeInJourney: number;
    readyToConfirm: number;
    confirmed: number;
    conversionPercent: number | null;
  };
  seatHealth: SeatCapacityHealth;
  scope: AdmissionsPopulationScope;
  funnel: BusinessFunnelStage[];
  processQueue: Array<{
    key: BusinessQueueStageKey;
    label: string;
    value: number;
    href: string;
  }>;
};

const BASE = "/admissions/applications";

type OfferingOption = {
  id: string;
  label: string;
  cycle_id: string;
  cycle_code?: string;
  cycle_name?: string;
  intake_id: string;
  intake_code?: string;
  intake_name?: string;
  programme_code: string;
  programme_name: string;
};

type WorkspaceFilters = {
  search: string;
  status: string;
  cycleId: string;
  intakeId: string;
  programmeId: string;
  offeringId: string;
  awardingUniversityId: string;
  businessRound: string;
  reachedRound: string;
  roundStatus: string;
  applicantSearch: string;
  datePreset: string;
  from: string;
  to: string;
};

const QUEUE_BADGE_ACTIVE =
  "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)] ring-2 ring-[var(--issm-brand)]/25 ring-offset-1";
const QUEUE_BADGE_IDLE =
  "border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)]";

type OfferingUniversityOption = {
  offeringId: string;
  awardingUniversityId: string;
  name: string;
  code: string;
};

const ROUND_ACTION: Partial<
  Record<AdmissionBusinessRoundId, { label: string; tab: string }>
> = {
  APPLICATION: { label: "Complete", tab: "overview" },
  PRE_SCREENING: { label: "Review docs", tab: "documents" },
  ROUND_1_MET: { label: "Send MET", tab: "assessment" },
  ROUND_2_INTERVIEW: { label: "Schedule Interview", tab: "interview" },
  ROUND_3_COUNSELLING: { label: "Counselling", tab: "counselling" },
  ROUND_4_FEES: { label: "Fees", tab: "fees" },
  ROUND_5_CONFIRMATION: { label: "Confirm", tab: "confirmation" },
  CONFIRMED: { label: "View confirmation", tab: "confirmation" },
  HANDOVER: { label: "Handover", tab: "handover" },
};

const INTAKE_LINKS = [
  { href: `${BASE}/import`, label: "Bulk Import", hint: "CSV / XLSX with validation" },
  { href: `${BASE}/intake-inbox`, label: "Intake Inbox", hint: "Failed intake retries" },
  { href: "/admissions/integrations", label: "Integrations", hint: "Website and channel intake" },
] as const;

const APPLICATIONS_PAGE_SIZES = ISSM_DATA_TABLE_PAGE_SIZES;

function StatusBadge({ status }: { status: AdmissionApplicationStatus }) {
  return (
    <AdmissionsStatusBadge
      domain="application"
      value={status}
      tone={toneForApplicationStatus(status)}
    />
  );
}

function RoundStageChip({ label }: { label: string }) {
  return (
    <span className="inline-flex max-w-full items-center rounded-md border border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--issm-navy)]">
      <span className="truncate">{label}</span>
    </span>
  );
}

function formatDate(value: string | null, timeZone?: string | null) {
  return formatAdmissionDate(value, timeZone);
}

function formatPct(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

function contextualRowAction(row: AdmissionApplicationListItem) {
  if (row.status === "CANCELLED") return null;
  const roundId = row.business_round_id as AdmissionBusinessRoundId | null | undefined;
  if (!roundId) return null;
  if (
    roundId === "PRE_SCREENING" &&
    /eligibility review/i.test(row.business_next_action ?? "")
  ) {
    return {
      label: "Review eligibility",
      href: `${BASE}/${row.id}?tab=eligibility`,
    };
  }
  const mapped = ROUND_ACTION[roundId];
  if (!mapped) return null;
  return {
    label: mapped.label,
    href: `${BASE}/${row.id}?tab=${mapped.tab}`,
  };
}

export function AdmissionsApplicationsWorkspace({
  applications,
  total,
  page,
  pageSize,
  filters,
  cycles,
  intakes,
  programmes,
  openOfferings: initialOpenOfferings,
  offeringUniversities: initialOfferingUniversities = [],
  awardingUniversities: initialAwardingUniversities = [],
  searchedApplicants: _searchedApplicants,
  institutionId,
  campusLabel: initialCampusLabel = "",
  canManageApplications,
  configured,
  loadError,
  roleLabel: _roleLabel,
  scopeLabel: _scopeLabel,
  analytics,
  analyticsScope,
  deferAnalytics = false,
  deferFilterChrome = false,
  initialMode = "list",
  timeZone: initialTimeZone = null,
}: {
  applications: AdmissionApplicationListItem[];
  total: number;
  page: number;
  pageSize: number;
  filters: WorkspaceFilters;
  cycles: AdmissionCycle[];
  intakes: AdmissionIntake[];
  programmes: Array<{ id: string; code: string; name: string }>;
  openOfferings: OfferingOption[];
  offeringUniversities?: OfferingUniversityOption[];
  awardingUniversities?: Array<{ id: string; name: string; code: string }>;
  searchedApplicants: AdmissionApplicant[];
  institutionId: string;
  /** Read-only operational campus. Staff cannot switch it on this form. */
  campusLabel?: string;
  canManageApplications: boolean;
  configured: boolean;
  loadError?: string;
  roleLabel: string;
  scopeLabel: string;
  analytics?: ApplicationsOperationsAnalytics | null;
  /** Scope used when deferring ops analytics off the RSC critical path. */
  analyticsScope?: AdmissionsPopulationScope;
  deferAnalytics?: boolean;
  /** Load offerings/university/campus chrome after paint on list/search/status paths. */
  deferFilterChrome?: boolean;
  initialMode?: "list" | "new";
  /** Institution IANA zone. Omitted values display in UTC, never the browser zone. */
  timeZone?: string | null;
}) {
  const router = useRouter();
  const [isFilterPending, startFilterTransition] = useTransition();
  const [mode, setMode] = useState<"list" | "new">(
    initialMode === "new" && canManageApplications ? "new" : "list",
  );
  const [liveCycles, setLiveCycles] = useState(cycles);
  const [liveIntakes, setLiveIntakes] = useState(intakes);
  const [liveProgrammes, setLiveProgrammes] = useState(programmes);
  const [liveOpenOfferings, setLiveOpenOfferings] = useState(initialOpenOfferings);
  const [liveOfferingUniversities, setLiveOfferingUniversities] = useState(
    initialOfferingUniversities,
  );
  const [liveAwardingUniversities, setLiveAwardingUniversities] = useState(
    initialAwardingUniversities,
  );
  const [liveCampusLabel, setLiveCampusLabel] = useState(initialCampusLabel);
  const [liveTimeZone, setLiveTimeZone] = useState(initialTimeZone);
  const openOfferings = liveOpenOfferings;
  const awardingUniversities = liveAwardingUniversities;
  const campusLabel = liveCampusLabel;
  const timeZone = liveTimeZone;
  const [createOfferingId, setCreateOfferingId] = useState(filters.offeringId || "");
  const [selectedApplicant, setSelectedApplicant] = useState<AdmissionApplicant | null>(null);
  const createUniversityOptions = useMemo(
    () =>
      liveOfferingUniversities.filter((row) => row.offeringId === createOfferingId),
    [createOfferingId, liveOfferingUniversities],
  );
  // Sync server-provided chrome after soft navigation without wiping deferred client fills.
  const [chromePropEpoch, setChromePropEpoch] = useState({
    cycles,
    intakes,
    programmes,
    openOfferings: initialOpenOfferings,
    offeringUniversities: initialOfferingUniversities,
    awardingUniversities: initialAwardingUniversities,
    campusLabel: initialCampusLabel,
    timeZone: initialTimeZone,
  });
  const hasServerChrome =
    cycles.length > 0 ||
    intakes.length > 0 ||
    programmes.length > 0 ||
    initialOpenOfferings.length > 0 ||
    initialOfferingUniversities.length > 0 ||
    initialAwardingUniversities.length > 0 ||
    Boolean(initialCampusLabel);
  if (
    hasServerChrome &&
    (cycles !== chromePropEpoch.cycles ||
      intakes !== chromePropEpoch.intakes ||
      programmes !== chromePropEpoch.programmes ||
      initialOpenOfferings !== chromePropEpoch.openOfferings ||
      initialOfferingUniversities !== chromePropEpoch.offeringUniversities ||
      initialAwardingUniversities !== chromePropEpoch.awardingUniversities ||
      initialCampusLabel !== chromePropEpoch.campusLabel ||
      initialTimeZone !== chromePropEpoch.timeZone)
  ) {
    setChromePropEpoch({
      cycles,
      intakes,
      programmes,
      openOfferings: initialOpenOfferings,
      offeringUniversities: initialOfferingUniversities,
      awardingUniversities: initialAwardingUniversities,
      campusLabel: initialCampusLabel,
      timeZone: initialTimeZone,
    });
    setLiveCycles(cycles);
    setLiveIntakes(intakes);
    setLiveProgrammes(programmes);
    setLiveOpenOfferings(initialOpenOfferings);
    setLiveOfferingUniversities(initialOfferingUniversities);
    setLiveAwardingUniversities(initialAwardingUniversities);
    setLiveCampusLabel(initialCampusLabel);
    setLiveTimeZone(initialTimeZone);
  }
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const intakeRef = useRef<HTMLDivElement>(null);
  const [draftScope, setDraftScope] = useState({
    cycleId: filters.cycleId,
    programmeId: filters.programmeId,
    offeringId: filters.offeringId,
    awardingUniversityId: filters.awardingUniversityId,
    intakeId: filters.intakeId,
  });
  const [liveRows, setLiveRows] = useState(applications);
  const [liveTotal, setLiveTotal] = useState(total);
  const [livePage, setLivePage] = useState(page);
  const [livePageSize, setLivePageSize] = useState(pageSize);
  const [liveFilters, setLiveFilters] = useState(filters);
  const [isListPending, setIsListPending] = useState(false);
  const [insightsOpen, setInsightsOpen] = useState(Boolean(analytics));
  const pageAbortRef = useRef<AbortController | null>(null);
  const pageFetchGenRef = useRef(0);
  const serverListKey = `${applications.map((row) => row.id).join("|")}|${total}|${page}|${pageSize}|${filters.search}|${filters.status}|${filters.businessRound}|${filters.reachedRound}|${filters.roundStatus}|${filters.datePreset}|${filters.from}|${filters.to}|${filters.cycleId}|${filters.intakeId}|${filters.programmeId}|${filters.offeringId}|${filters.awardingUniversityId}`;
  const [syncedServerListKey, setSyncedServerListKey] = useState(serverListKey);
  if (serverListKey !== syncedServerListKey) {
    setSyncedServerListKey(serverListKey);
    setLiveRows(applications);
    setLiveTotal(total);
    setLivePage(page);
    setLivePageSize(pageSize);
    setLiveFilters(filters);
    if (analytics) setInsightsOpen(true);
  }

  const applicationsKey = useMemo(
    () => liveRows.map((row) => row.id).join("|"),
    [liveRows],
  );
  const [journeyById, setJourneyById] = useState<
    Record<
      string,
      {
        business_round_label: string;
        business_round_id: string | null;
        business_next_action: string;
        business_round_status: string;
      }
    >
  >({});
  const [journeyKey, setJourneyKey] = useState(applicationsKey);
  const [deferredAnalytics, setDeferredAnalytics] =
    useState<ApplicationsOperationsAnalytics | null>(null);
  const analyticsScopeKey = useMemo(
    () =>
      [
        analyticsScope?.cycleId ?? "",
        analyticsScope?.programmeId ?? "",
        analyticsScope?.offeringId ?? "",
        analyticsScope?.intakeId ?? "",
        analyticsScope?.awardingUniversityId ?? "",
        liveFilters.datePreset,
        liveFilters.from,
        liveFilters.to,
      ].join("|"),
    [
      analyticsScope?.cycleId,
      analyticsScope?.programmeId,
      analyticsScope?.offeringId,
      analyticsScope?.intakeId,
      analyticsScope?.awardingUniversityId,
      liveFilters.datePreset,
      liveFilters.from,
      liveFilters.to,
    ],
  );
  const [deferredAnalyticsKey, setDeferredAnalyticsKey] = useState(analyticsScopeKey);

  const liveAnalytics =
    analytics ??
    (deferredAnalyticsKey === analyticsScopeKey ? deferredAnalytics : null);

  const displayedApplications = useMemo(() => {
    if (journeyKey !== applicationsKey) return liveRows;
    return liveRows.map((row) => {
      const enrich = journeyById[row.id];
      if (!enrich) return row;
      return {
        ...row,
        business_round_label: enrich.business_round_label,
        business_round_id: enrich.business_round_id,
        business_next_action: enrich.business_next_action,
        business_round_status: enrich.business_round_status,
      };
    });
  }, [liveRows, applicationsKey, journeyById, journeyKey]);

  useEffect(() => {
    const needsServerJourney =
      liveFilters.businessRound !== "ALL" ||
      liveFilters.reachedRound !== "ALL" ||
      liveFilters.roundStatus !== "ALL";
    if (needsServerJourney || liveRows.length === 0) return;

    let cancelled = false;
    void (async () => {
      const result = await enrichApplicationsJourneyAction(
        liveRows.map((row) => ({
          id: row.id,
          status: row.status,
          offeringId: row.admission_program_offering_id,
        })),
      );
      if (cancelled || !result.ok) return;
      const next: typeof journeyById = {};
      for (const row of result.rows) {
        next[row.id] = {
          business_round_label: row.business_round_label,
          business_round_id: row.business_round_id,
          business_next_action: row.business_next_action,
          business_round_status: row.business_round_status,
        };
      }
      setJourneyById(next);
      setJourneyKey(applicationsKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    liveRows,
    applicationsKey,
    liveFilters.businessRound,
    liveFilters.reachedRound,
    liveFilters.roundStatus,
  ]);

  // Ops analytics only when Insights is open (or Command Center drill already provided data).
  useEffect(() => {
    if (!insightsOpen || !configured || analytics) return;
    if (!analyticsScope) return;
    if (deferredAnalyticsKey === analyticsScopeKey && deferredAnalytics) return;
    let cancelled = false;
    void (async () => {
      const result = await loadApplicationsOperationsAnalyticsAction(analyticsScope);
      if (cancelled || !result.ok) return;
      setDeferredAnalytics(result.analytics);
      setDeferredAnalyticsKey(analyticsScopeKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    analytics,
    analyticsScope,
    analyticsScopeKey,
    configured,
    deferredAnalytics,
    deferredAnalyticsKey,
    insightsOpen,
  ]);

  // Legacy deferAnalytics prop kept for callers; Insights gate owns the fetch.
  void deferAnalytics;

  useEffect(() => {
    if (!deferFilterChrome || !configured) return;
    const hasChrome =
      liveCycles.length > 0 ||
      liveProgrammes.length > 0 ||
      liveOpenOfferings.length > 0 ||
      liveAwardingUniversities.length > 0;
    if (hasChrome) return;
    let cancelled = false;
    void (async () => {
      const result = await loadApplicationsFilterChromeAction();
      if (cancelled || !result.ok) return;
      setLiveCycles(result.chrome.cycles);
      setLiveIntakes(result.chrome.intakes);
      setLiveProgrammes(result.chrome.programmes);
      setLiveOpenOfferings(result.chrome.openOfferings);
      setLiveOfferingUniversities(result.chrome.offeringUniversities);
      setLiveAwardingUniversities(result.chrome.awardingUniversities);
      setLiveCampusLabel(result.chrome.campusLabel);
      setLiveTimeZone(result.chrome.timeZone);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    configured,
    deferFilterChrome,
    liveAwardingUniversities.length,
    liveCycles.length,
    liveOpenOfferings.length,
    liveProgrammes.length,
  ]);

  function navigateWithFilters(href: string, _optimistic?: { roundStatus?: string }) {
    void _optimistic;
    startFilterTransition(() => {
      router.push(href);
    });
  }

  function syncApplicationsPageUrl(
    nextFilters: WorkspaceFilters,
    nextPage: number,
    nextPageSize: number,
  ) {
    const href = hrefFor(
      {
        ...nextFilters,
        page: nextPage,
        pageSize: nextPageSize,
        mode: "list",
      },
      nextFilters,
    );
    window.history.replaceState(window.history.state, "", href);
  }

  function buildApplicationsPageInput(
    nextFilters: WorkspaceFilters,
    nextPage: number,
    nextPageSize: number,
  ) {
    return {
      page: nextPage,
      pageSize: nextPageSize,
      search: nextFilters.search,
      status: nextFilters.status,
      cycleId: nextFilters.cycleId || undefined,
      intakeId: nextFilters.intakeId || undefined,
      programmeId: nextFilters.programmeId || undefined,
      offeringId: nextFilters.offeringId || undefined,
      awardingUniversityId: nextFilters.awardingUniversityId || undefined,
      businessRound: nextFilters.businessRound,
      reachedRound: nextFilters.reachedRound,
      roundStatus: nextFilters.roundStatus,
      datePreset: nextFilters.datePreset || "LAST_30_DAYS",
      from: nextFilters.from || undefined,
      to: nextFilters.to || undefined,
    };
  }

  async function loadApplicationsPage(
    nextFilters: WorkspaceFilters,
    nextPage: number,
    nextPageSize: number,
    options?: { showPending?: boolean },
  ) {
    const safePage = Math.max(1, Math.floor(nextPage) || 1);
    const safeSize = nextPageSize;
    setLiveFilters(nextFilters);
    setLivePage(safePage);
    setLivePageSize(safeSize);
    syncApplicationsPageUrl(nextFilters, safePage, safeSize);

    const gen = ++pageFetchGenRef.current;
    pageAbortRef.current?.abort();
    const abort = new AbortController();
    pageAbortRef.current = abort;
    if (options?.showPending) setIsListPending(true);
    try {
      const result = await fetchApplicationsPageClient(
        buildApplicationsPageInput(nextFilters, safePage, safeSize),
        abort.signal,
      );
      if (gen !== pageFetchGenRef.current || abort.signal.aborted) return;
      if (!result.ok) {
        if (result.code === "ABORTED" || result.message === "aborted") return;
        return;
      }
      setLiveRows(result.rows);
      setLiveTotal(result.total);
      setLivePage(result.page);
      setLivePageSize(result.pageSize);
    } finally {
      if (gen === pageFetchGenRef.current) setIsListPending(false);
    }
  }

  function applyDateGo(next: LeadDeskDateRangeValue) {
    const nextFilters: WorkspaceFilters = {
      ...liveFilters,
      datePreset: next.preset,
      from: next.from,
      to: next.to,
      search: liveFilters.search,
    };
    navigateWithFilters(
      hrefFor(
        {
          ...nextFilters,
          page: 1,
          pageSize: livePageSize,
          mode: "list",
        },
        nextFilters,
      ),
    );
  }

  useEffect(() => {
    if (!intakeOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (!intakeRef.current?.contains(event.target as Node)) {
        setIntakeOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setIntakeOpen(false);
    }
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [intakeOpen]);

  function syncDraftScopeFromFilters() {
    setDraftScope({
      cycleId: liveFilters.cycleId,
      programmeId: liveFilters.programmeId,
      offeringId: liveFilters.offeringId,
      awardingUniversityId: liveFilters.awardingUniversityId,
      intakeId: liveFilters.intakeId,
    });
  }

  function toggleFiltersOpen() {
    if (filtersOpen) {
      setFiltersOpen(false);
      return;
    }
    syncDraftScopeFromFilters();
    setFiltersOpen(true);
  }

  const selectedProgramme = useMemo(
    () => liveProgrammes.find((programme) => programme.id === liveFilters.programmeId) ?? null,
    [liveFilters.programmeId, liveProgrammes],
  );

  const scopedOfferings = useMemo(() => {
    return openOfferings.filter((offering) => {
      if (liveFilters.cycleId && offering.cycle_id !== liveFilters.cycleId) return false;
      if (liveFilters.intakeId && offering.intake_id !== liveFilters.intakeId) return false;
      if (selectedProgramme && offering.programme_code !== selectedProgramme.code) {
        return false;
      }
      return true;
    });
  }, [liveFilters.cycleId, liveFilters.intakeId, openOfferings, selectedProgramme]);

  const draftProgramme = useMemo(
    () => liveProgrammes.find((programme) => programme.id === draftScope.programmeId) ?? null,
    [draftScope.programmeId, liveProgrammes],
  );

  const draftScopedOfferings = useMemo(() => {
    return openOfferings.filter((offering) => {
      if (draftScope.cycleId && offering.cycle_id !== draftScope.cycleId) return false;
      if (draftScope.intakeId && offering.intake_id !== draftScope.intakeId) return false;
      if (draftProgramme && offering.programme_code !== draftProgramme.code) return false;
      return true;
    });
  }, [draftProgramme, draftScope.cycleId, draftScope.intakeId, openOfferings]);

  const academicScope = useMemo<AdmissionsPopulationScope>(
    () => ({
      cycleId: liveFilters.cycleId || undefined,
      programmeId: liveFilters.programmeId || undefined,
      intakeId: liveFilters.intakeId || undefined,
      offeringId: liveFilters.offeringId || undefined,
      awardingUniversityId: liveFilters.awardingUniversityId || undefined,
    }),
    [
      liveFilters.awardingUniversityId,
      liveFilters.cycleId,
      liveFilters.intakeId,
      liveFilters.offeringId,
      liveFilters.programmeId,
    ],
  );

  const [identity, setIdentity] = useState({
    firstName: "",
    middleName: "",
    lastName: "",
    email: "",
    mobile: "",
    alternateMobile: "",
    dateOfBirth: "",
  });
  const [identityMatches, setIdentityMatches] = useState<AdmissionApplicant[]>([]);
  const [identityLookupNote, setIdentityLookupNote] = useState("");

  useEffect(() => {
    if (mode !== "new") return;
    const term = identity.email.trim() || identity.mobile.trim();
    if (term.length < 3) return;
    const handle = window.setTimeout(() => {
      void searchApplicantsAction(term).then((result) => {
        if (!result.ok) {
          setIdentityMatches([]);
          setIdentityLookupNote(result.message);
          return;
        }
        setIdentityMatches(result.rows);
        setIdentityLookupNote(
          result.rows.length === 0 ? "No existing applicant matches this email or mobile." : "",
        );
      });
    }, 350);
    return () => window.clearTimeout(handle);
  }, [identity.email, identity.mobile, mode]);

  const [createAppResult, createAppFormAction, createAppPending] = useActionState(
    async (_prev: AdmissionsIntakeActionResult | null, formData: FormData) => {
      const result = await createManualApplicationIntakeAction(formData);
      if (result.ok && result.applicationId) {
        router.push(`${BASE}/${result.applicationId}`);
      }
      return result;
    },
    null,
  );
  useActionResultToast(createAppResult);

  function hrefFor(
    next: Partial<WorkspaceFilters> & { page?: number; pageSize?: number; mode?: "list" | "new" },
    baseFilters: WorkspaceFilters = liveFilters,
  ) {
    const params = new URLSearchParams();
    const merged = { ...baseFilters, ...next };
    if (merged.search) params.set("search", merged.search);
    if (merged.status && merged.status !== "ALL") params.set("status", merged.status);
    if (merged.cycleId) params.set("cycleId", merged.cycleId);
    if (merged.intakeId) params.set("intakeId", merged.intakeId);
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.offeringId) params.set("offeringId", merged.offeringId);
    if (merged.awardingUniversityId) {
      params.set("awardingUniversityId", merged.awardingUniversityId);
    }
    if (merged.businessRound && merged.businessRound !== "ALL") {
      params.set("businessRound", merged.businessRound);
    }
    if (merged.reachedRound && merged.reachedRound !== "ALL") {
      params.set("reachedRound", merged.reachedRound);
    }
    if (merged.roundStatus && merged.roundStatus !== "ALL") {
      params.set("roundStatus", merged.roundStatus);
    }
    if (merged.applicantSearch) params.set("applicantSearch", merged.applicantSearch);
    const datePreset = merged.datePreset || "LAST_30_DAYS";
    if (datePreset !== "LAST_30_DAYS") params.set("datePreset", datePreset);
    if (datePreset === "CUSTOM") {
      if (merged.from) params.set("from", merged.from);
      if (merged.to) params.set("to", merged.to);
    } else if (datePreset === "ALL") {
      params.set("datePreset", "ALL");
    }
    if (next.mode === "new" || (mode === "new" && next.mode !== "list")) {
      params.set("mode", "new");
    }
    const nextPageSize = next.pageSize ?? livePageSize;
    if (nextPageSize && nextPageSize !== 25) params.set("pageSize", String(nextPageSize));
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  const applicationColumns = useMemo<IssmDataTableColumn<AdmissionApplicationListItem>[]>(
    () => [
      {
        key: "applicant",
        label: "Applicant",
        getValue: (row) =>
          admissionApplicantDisplayName({
            first_name: row.applicant_first_name,
            middle_name: row.applicant_middle_name,
            last_name: row.applicant_last_name,
          }),
      },
      {
        key: "application_number",
        label: "App ID",
        getValue: (row) => row.application_number,
      },
      {
        key: "programme",
        label: "Programme",
        getValue: (row) => `${row.programme_code} · ${row.programme_name}`,
        className: "hidden md:table-cell",
      },
      {
        key: "university",
        label: "Awarding University",
        getValue: (row) => row.awarding_university_name ?? "",
        className: "hidden lg:table-cell",
      },
      {
        key: "round",
        label: "Current Round",
        getValue: (row) => row.business_round_label ?? "",
      },
      {
        key: "round_status",
        label: "Round Status",
        getValue: (row) => row.business_round_status ?? "",
        className: "hidden sm:table-cell",
      },
      {
        key: "next_action",
        label: "Next Action",
        getValue: (row) => row.business_next_action ?? "",
        className: "hidden lg:table-cell",
      },
      {
        key: "updated",
        label: "Last Activity",
        getValue: (row) => row.updated_at ?? row.submitted_at ?? row.created_at ?? "",
        className: "hidden lg:table-cell",
      },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
      },
    ],
    [],
  );

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<WorkspaceFilters> }> = [];
    if (liveFilters.cycleId) {
      const cycle = liveCycles.find((row) => row.id === liveFilters.cycleId);
      chips.push({
        key: "cycleId",
        label: `Cycle: ${cycle?.code ?? "Selected"}`,
        clear: { cycleId: "", offeringId: "", intakeId: "" },
      });
    }
    if (liveFilters.programmeId) {
      const programme = liveProgrammes.find((row) => row.id === liveFilters.programmeId);
      chips.push({
        key: "programmeId",
        label: `Programme: ${programme?.code ?? "Selected"}`,
        clear: { programmeId: "", offeringId: "" },
      });
    }
    if (liveFilters.offeringId) {
      const offering = openOfferings.find((row) => row.id === liveFilters.offeringId);
      chips.push({
        key: "offeringId",
        label: `Offering: ${offering?.label ?? "Selected"}`,
        clear: { offeringId: "", intakeId: "" },
      });
    }
    if (liveFilters.intakeId && !liveFilters.offeringId) {
      const intake = liveIntakes.find((row) => row.id === liveFilters.intakeId);
      chips.push({
        key: "intakeId",
        label: `Intake: ${intake?.code ?? "Selected"}`,
        clear: { intakeId: "" },
      });
    }
    if (liveFilters.awardingUniversityId) {
      const university = awardingUniversities.find(
        (row) => row.id === liveFilters.awardingUniversityId,
      );
      chips.push({
        key: "awardingUniversityId",
        label: `University: ${
          liveFilters.awardingUniversityId === "NONE"
            ? "University Not Set"
            : (university?.name ?? "Selected")
        }`,
        clear: { awardingUniversityId: "" },
      });
    }
    if (liveFilters.businessRound && liveFilters.businessRound !== "ALL") {
      chips.push({
        key: "businessRound",
        label: `Round: ${ADMISSION_BUSINESS_ROUND_LABELS[liveFilters.businessRound as AdmissionBusinessRoundId] ?? liveFilters.businessRound}`,
        clear: { businessRound: "ALL" },
      });
    }
    if (liveFilters.reachedRound && liveFilters.reachedRound !== "ALL") {
      chips.push({
        key: "reachedRound",
        label: `Reached: ${ADMISSION_BUSINESS_ROUND_LABELS[liveFilters.reachedRound as AdmissionBusinessRoundId] ?? liveFilters.reachedRound}`,
        clear: { reachedRound: "ALL" },
      });
    }
    if (liveFilters.roundStatus && liveFilters.roundStatus !== "ALL") {
      chips.push({
        key: "roundStatus",
        label: `Round status: ${liveFilters.roundStatus}`,
        clear: { roundStatus: "ALL" },
      });
    }
    if (liveFilters.status && liveFilters.status !== "ALL") {
      chips.push({
        key: "status",
        label: `Outcome: ${ADMISSION_APPLICATION_STATUS_LABELS[liveFilters.status as AdmissionApplicationStatus] ?? liveFilters.status}`,
        clear: { status: "ALL" },
      });
    }
    return chips;
  }, [awardingUniversities, liveFilters, liveCycles, liveIntakes, liveProgrammes, openOfferings]);

  const clearAllFiltersHref = hrefFor({
    cycleId: "",
    programmeId: "",
    offeringId: "",
    awardingUniversityId: "",
    intakeId: "",
    businessRound: "ALL",
    reachedRound: "ALL",
    roundStatus: "ALL",
    status: "ALL",
    page: 1,
  });

  const filterBadgeCount = activeFilterChips.length;
  const creating = mode === "new";
  const overview = liveAnalytics?.overview;
  const seatHealth = liveAnalytics?.seatHealth;
  const funnel = liveAnalytics?.funnel ?? [];
  const processQueue = liveAnalytics?.processQueue ?? [];
  const isBusy = isFilterPending || isListPending;
  const activeQueueKey =
    liveFilters.businessRound === "CONFIRMED"
      ? "CONFIRMED"
      : liveFilters.status === "SUBMITTED" &&
          liveFilters.businessRound === "ALL" &&
          liveFilters.reachedRound === "ALL" &&
          liveFilters.roundStatus === "ALL"
        ? "ACTIVE"
        : "ALL";

  return (
    <div className="max-w-full min-w-0 space-y-3 overflow-x-hidden">
      <AdmissionsPageHeader
        className="relative mb-3 border-b-0 pb-0 [&>div:last-child]:ml-auto"
        actions={
          <AdmissionsBackButton
            label="Back"
            fallbackHref="/admissions/dashboard"
            compactOnMobile={false}
            className="border-0 bg-transparent text-[var(--issm-ink)] shadow-none hover:bg-transparent [&_svg]:text-[#c93656]"
          />
        }
      />

      <LeadDeskDateRangeBar
        value={{
          preset: (liveFilters.datePreset || "LAST_30_DAYS") as AdmissionDateRangePreset,
          from: liveFilters.from || "",
          to: liveFilters.to || "",
          queue: "ALL",
        }}
        queueOptions={[{ key: "ALL", label: "Applications" }]}
        showQueue={false}
        timeZone={timeZone}
        busy={isBusy}
        onGo={applyDateGo}
        testId="applications-date-range"
        filtersSlot={
          <div className="flex w-full flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={filtersOpen || filterBadgeCount > 0 ? "default" : "outline"}
              className="h-10 min-w-[5.5rem] flex-1 justify-center sm:flex-none"
              onClick={toggleFiltersOpen}
              aria-expanded={filtersOpen}
            >
              <Filter className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Filters
              {filterBadgeCount > 0 ? (
                <span className="ml-1.5 inline-flex min-w-[1.1rem] items-center justify-center rounded-full bg-white/90 px-1 text-[10px] font-bold text-[var(--issm-brand)]">
                  {filterBadgeCount}
                </span>
              ) : null}
            </Button>
            <div className="relative flex-1 sm:flex-none" ref={intakeRef}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-10 w-full justify-center px-2 sm:w-auto"
                onClick={() => setIntakeOpen((open) => !open)}
                aria-expanded={intakeOpen}
                aria-haspopup="menu"
              >
                <Inbox className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate">Other intake</span>
                <ChevronDown className="ml-1 h-3.5 w-3.5 shrink-0" aria-hidden />
              </Button>
              {intakeOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 z-40 mt-1 w-[min(16.5rem,calc(100vw-2rem))] rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-1 shadow-lg"
                >
                  {INTAKE_LINKS.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      role="menuitem"
                      className="block rounded-md px-2.5 py-2 no-underline hover:bg-[var(--issm-brand-soft)]/50"
                      onClick={() => setIntakeOpen(false)}
                    >
                      <span className="block text-[12px] font-semibold text-[var(--issm-ink)]">
                        {item.label}
                      </span>
                      <span className="block text-[11px] text-[var(--issm-muted)]">{item.hint}</span>
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
            {canManageApplications ? (
              <Button
                type="button"
                size="sm"
                className="h-10 min-w-[8rem] flex-1 justify-center rounded-[2px] bg-[var(--issm-brand)] px-2 text-white hover:bg-[var(--issm-brand-dark)] sm:flex-none"
                aria-label="New application"
                onClick={() => {
                  setSelectedApplicant(null);
                  setMode("new");
                }}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden />
                <span className="ml-1 truncate">New Application</span>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={insightsOpen ? "default" : "outline"}
              className="h-10 min-w-[5.5rem] flex-1 justify-center sm:flex-none"
              aria-expanded={insightsOpen}
              data-testid="applications-insights-toggle"
              onClick={() => setInsightsOpen((open) => !open)}
            >
              Insights
            </Button>
          </div>
        }
      />

      {!configured ? (
        <AdmissionsErrorState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}

      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load applications"
          description="Applications could not be loaded. Check your connection and try again."
          onRetry={() => router.refresh()}
        />
      ) : null}

      {insightsOpen && liveAnalytics ? (
        <div className="space-y-3" data-testid="applications-insights-panel">
          <div
            className="grid grid-cols-2 items-stretch gap-2 sm:grid-cols-3 xl:grid-cols-3"
            aria-busy={isBusy || undefined}
          >
            <AdmissionsStatCard
              label="Capacity"
              value={seatHealth?.seatCapacity ?? "—"}
              href={appendScopeToHref("/admissions/confirmed", academicScope)}
              hint={
                liveFilters.awardingUniversityId
                  ? `${seatHealth?.label ?? "Seat capacity"} · Offering-wide`
                  : (seatHealth?.label ?? "Seat capacity")
              }
              className="!py-2.5"
            />
            <AdmissionsStatCard
              label="Remaining"
              value={
                seatHealth == null || seatHealth.seatCapacity == null
                  ? "—"
                  : seatHealth.overCapacity
                    ? `Over by ${Math.max(0, seatHealth.confirmed - seatHealth.seatCapacity)}`
                    : (seatHealth.remaining ?? 0)
              }
              href={appendScopeToHref("/admissions/confirmed", academicScope)}
              hint={liveFilters.awardingUniversityId ? "Offering-wide" : "Seats left"}
              tone={seatHealth?.overCapacity ? "danger" : "default"}
              className="!py-2.5"
            />
            <AdmissionsStatCard
              label="App → Confirmed %"
              value={formatPct(overview?.conversionPercent)}
              href={hrefFor({
                businessRound: "CONFIRMED",
                status: "ALL",
                page: 1,
              })}
              tone="brand"
              className="!py-2.5"
            />
          </div>

          {funnel.length > 0 ? (
            <AdmissionsSectionCard
              title="Reached funnel"
              description="Applicants who reached each round — click to filter by reached stage."
            >
              <ol className="m-0 flex w-full min-w-0 max-w-full gap-2 overflow-x-auto p-0 pb-1 max-[1024px]:[contain:inline-size]">
                {funnel.map((stage, index) => (
                  <li key={stage.key} className="list-none min-w-[8.5rem] shrink-0 flex-1">
                    <Link
                      href={stage.href}
                      className="block h-full rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-2.5 py-2 no-underline transition hover:border-[var(--issm-brand)]/40"
                    >
                      <p className="m-0 truncate text-[11px] font-semibold text-[var(--issm-ink)]">
                        {stage.label}
                      </p>
                      <p className="m-0 mt-0.5 text-lg font-bold tabular-nums text-[var(--issm-ink)]">
                        {stage.count}
                      </p>
                      {index > 0 ? (
                        <p className="m-0 mt-0.5 text-[10px] text-[var(--issm-muted)]">
                          {formatPct(stage.conversionFromPrevious)} from prior
                          {stage.dropOffFromPrevious != null
                            ? ` · −${stage.dropOffFromPrevious} drop-off`
                            : ""}
                        </p>
                      ) : (
                        <p className="m-0 mt-0.5 text-[10px] text-[var(--issm-muted)]">
                          Submitted applications
                        </p>
                      )}
                    </Link>
                  </li>
                ))}
              </ol>
            </AdmissionsSectionCard>
          ) : null}

          {processQueue.length > 0 ? (
            <AdmissionsSectionCard
              title="Current workload"
              description="Applications currently waiting in each business round."
            >
              <ul className="m-0 grid gap-1.5 p-0 sm:grid-cols-2 xl:grid-cols-4">
                {processQueue.map((item) => (
                  <li key={item.key} className="list-none">
                    <Link
                      href={item.href}
                      className="flex items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] px-2.5 py-2 no-underline transition hover:border-[var(--issm-brand)]/40"
                    >
                      <span className="truncate text-[12px] font-semibold text-[var(--issm-ink)]">
                        {item.label}
                      </span>
                      <span className="tabular-nums text-[13px] font-bold text-[var(--issm-ink)]">
                        {item.value}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </AdmissionsSectionCard>
          ) : null}
        </div>
      ) : insightsOpen && !liveAnalytics ? (
        <p
          className="m-0 text-[12px] text-[var(--issm-muted)]"
          data-testid="applications-insights-loading"
        >
          Loading insights…
        </p>
      ) : null}

      {creating && canManageApplications ? (
        <AdmissionsModal
          open
          onClose={() => {
            setMode("list");
            setSelectedApplicant(null);
          }}
          title="New application"
          description="Enter the student, then choose the programme offering. A matching applicant is reused. A new applicant is created only when none exists."
          size="lg"
          className="sm:max-w-3xl"
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setMode("list")}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="new-application-form"
                name="submit"
                value="false"
                variant="outline"
                disabled={
                  createAppPending ||
                  openOfferings.length === 0 ||
                  !createOfferingId ||
                  createUniversityOptions.length === 0
                }
               loading={createAppPending} loadingLabel="Saving…">
                Save draft
              </Button>
              <Button
                type="submit"
                form="new-application-form"
                name="submit"
                value="true"
                disabled={
                  createAppPending ||
                  openOfferings.length === 0 ||
                  !createOfferingId ||
                  createUniversityOptions.length === 0
                }
               loading={createAppPending} loadingLabel="Submitting…">
                Submit application
              </Button>
            </div>
          }
        >
          <form id="new-application-form" action={createAppFormAction} className="space-y-3" data-issm-confirm="save">
            <input type="hidden" name="institutionId" value={institutionId} />
            {selectedApplicant ? (
              <input type="hidden" name="applicantId" value={selectedApplicant.id} />
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <AdmissionsField id="new-firstName" label="First name" required>
                <Input
                  id="new-firstName"
                  name="firstName"
                  required
                  value={identity.firstName}
                  onChange={(event) =>
                    setIdentity((current) => ({ ...current, firstName: event.target.value }))
                  }
                />
              </AdmissionsField>
              <AdmissionsField id="new-middleName" label="Middle name">
                <Input
                  id="new-middleName"
                  name="middleName"
                  value={identity.middleName}
                  onChange={(event) =>
                    setIdentity((current) => ({ ...current, middleName: event.target.value }))
                  }
                />
              </AdmissionsField>
              <AdmissionsField id="new-lastName" label="Last name" required>
                <Input
                  id="new-lastName"
                  name="lastName"
                  required
                  value={identity.lastName}
                  onChange={(event) =>
                    setIdentity((current) => ({ ...current, lastName: event.target.value }))
                  }
                />
              </AdmissionsField>
              <AdmissionsField id="new-email" label="Email" required>
                <Input
                  id="new-email"
                  name="email"
                  type="email"
                  required
                  value={identity.email}
                  onChange={(event) => {
                    setSelectedApplicant(null);
                    if (event.target.value.trim().length < 3 && identity.mobile.trim().length < 3) {
                      setIdentityMatches([]);
                      setIdentityLookupNote("");
                    }
                    setIdentity((current) => ({ ...current, email: event.target.value }));
                  }}
                />
              </AdmissionsField>
              <AdmissionsField id="new-mobile" label="Mobile" required>
                <Input
                  id="new-mobile"
                  name="mobile"
                  required
                  value={identity.mobile}
                  onChange={(event) => {
                    setSelectedApplicant(null);
                    if (event.target.value.trim().length < 3 && identity.email.trim().length < 3) {
                      setIdentityMatches([]);
                      setIdentityLookupNote("");
                    }
                    setIdentity((current) => ({ ...current, mobile: event.target.value }));
                  }}
                />
              </AdmissionsField>
              <AdmissionsField id="new-alternateMobile" label="Alternate mobile">
                <Input
                  id="new-alternateMobile"
                  name="alternateMobile"
                  value={identity.alternateMobile}
                  onChange={(event) =>
                    setIdentity((current) => ({ ...current, alternateMobile: event.target.value }))
                  }
                />
              </AdmissionsField>
              <AdmissionsField id="new-dateOfBirth" label="Date of birth">
                <input type="hidden" name="dateOfBirth" value={identity.dateOfBirth} />
                <div className="h-10 overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white">
                  <AdmissionsDatePicker
                    value={identity.dateOfBirth}
                    onChange={(next) =>
                      setIdentity((current) => ({ ...current, dateOfBirth: next }))
                    }
                    placeholder="Select date of birth"
                    aria-label="Date of birth"
                    minYear={new Date().getFullYear() - 90}
                    maxYear={new Date().getFullYear() - 10}
                  />
                </div>
              </AdmissionsField>
            </div>
            {identityMatches.length > 0 ? (
              <div className="space-y-2 rounded-md border border-[var(--issm-line)] p-2">
                <p className="m-0 text-[12px] font-semibold">Matching applicants</p>
                <ul className="m-0 space-y-1 p-0">
                  {identityMatches.map((applicant) => (
                    <li key={applicant.id} className="flex list-none items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[12px]">
                        {admissionApplicantDisplayName(applicant)} · {applicant.email} · {applicant.mobile}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedApplicant?.id === applicant.id ? "default" : "outline"}
                        onClick={() => {
                          setSelectedApplicant(applicant);
                          setIdentity({
                            firstName: applicant.first_name,
                            middleName: applicant.middle_name ?? "",
                            lastName: applicant.last_name,
                            email: applicant.email,
                            mobile: applicant.mobile,
                            alternateMobile: applicant.alternate_mobile ?? "",
                            dateOfBirth: applicant.date_of_birth ?? "",
                          });
                        }}
                      >
                        Use existing
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : identityLookupNote ? (
              <p className="m-0 text-[12px] text-[var(--issm-muted)]">{identityLookupNote}</p>
            ) : null}
            <AdmissionsField id="new-applicationCampus" label="Campus">
              <p id="new-applicationCampus" className="m-0 text-sm font-semibold" data-campus-readonly="true">
                {campusLabel || "—"}
              </p>
            </AdmissionsField>
            <AdmissionsField id="new-admissionProgramOfferingId" label="Programme offering" required>
              <select
                id="new-admissionProgramOfferingId"
                name="admissionProgramOfferingId"
                required
                className={admissionsControlClassName}
                value={createOfferingId}
                onChange={(event) => setCreateOfferingId(event.target.value)}
              >
                <option value="">Select an OPEN offering</option>
                {(scopedOfferings.length > 0 ? scopedOfferings : openOfferings).map((offering) => (
                  <option key={offering.id} value={offering.id}>
                    {offering.label}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            <AdmissionsField id="new-awardingUniversityId" label="Awarding university">
              {createOfferingId && createUniversityOptions.length === 0 ? (
                <p className="m-0 text-sm text-amber-800">
                  No awarding university is mapped to this offering. Configure it in Admissions Setup.
                </p>
              ) : (
                <select
                  id="new-awardingUniversityId"
                  name="awardingUniversityId"
                  className={admissionsControlClassName}
                  defaultValue={
                    createUniversityOptions.length === 1
                      ? createUniversityOptions[0].awardingUniversityId
                      : ""
                  }
                  key={`${createOfferingId}:${createUniversityOptions.length}`}
                >
                  {createUniversityOptions.length !== 1 ? (
                    <option value="">Optional — assign at confirmation</option>
                  ) : null}
                  {createUniversityOptions.map((row) => (
                    <option key={row.awardingUniversityId} value={row.awardingUniversityId}>
                      {row.name}
                    </option>
                  ))}
                </select>
              )}
            </AdmissionsField>
            {createAppResult && !createAppResult.ok ? (
              <AdmissionsErrorState title="Could not create application" description={createAppResult.message} />
            ) : null}
          </form>
        </AdmissionsModal>
      ) : null}
      {true ? (
        <>
          {activeFilterChips.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/60 px-2.5 py-2">
              {activeFilterChips.map((chip) => (
                <Link
                  key={chip.key}
                  href={hrefFor({ ...chip.clear, page: 1 })}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2.5 text-[11px] font-semibold text-[var(--issm-ink)] no-underline"
                >
                  {chip.label}
                  <span aria-hidden>×</span>
                </Link>
              ))}
              <Button asChild size="sm" variant="ghost">
                <Link href={clearAllFiltersHref}>Clear filters</Link>
              </Button>
            </div>
          ) : null}

          <AdmissionsSectionCard
            description={isBusy ? "Updating results…" : undefined}
            className={cn("border-[var(--issm-line)] transition-opacity duration-150", isBusy && "opacity-60")}
          >
            <div
              className="mb-3 flex justify-start"
              data-testid="applications-queue-badges"
            >
              <div
                className="flex flex-wrap items-center justify-start gap-1.5"
                aria-label="Application queue totals"
              >
                {(
                  [
                    {
                      key: "ALL",
                      label: "Applications",
                      count: overview?.applications ?? liveTotal,
                      href: hrefFor({
                        businessRound: "ALL",
                        reachedRound: "ALL",
                        roundStatus: "ALL",
                        status: "ALL",
                        page: 1,
                      }),
                    },
                    {
                      key: "ACTIVE",
                      label: "Active",
                      count: overview?.activeInJourney ?? null,
                      href: hrefFor({
                        status: "SUBMITTED",
                        businessRound: "ALL",
                        reachedRound: "ALL",
                        roundStatus: "ALL",
                        page: 1,
                      }),
                    },
                    {
                      key: "CONFIRMED",
                      label: "Confirmed",
                      count: overview?.confirmed ?? null,
                      href: hrefFor({
                        businessRound: "CONFIRMED",
                        status: "ALL",
                        reachedRound: "ALL",
                        roundStatus: "ALL",
                        page: 1,
                      }),
                    },
                  ] as const
                ).map((card) => {
                  const active = activeQueueKey === card.key;
                  return (
                    <button
                      key={card.key}
                      type="button"
                      title={card.label}
                      onClick={() => navigateWithFilters(card.href)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-[2px] border px-2 py-1 text-[11px] font-semibold",
                        active ? QUEUE_BADGE_ACTIVE : QUEUE_BADGE_IDLE,
                      )}
                    >
                      <span>{card.label}</span>
                      <span className="tabular-nums">
                        {card.count == null ? "—" : card.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            {displayedApplications.length === 0 &&
            !liveFilters.search.trim() &&
            !isBusy &&
            filterBadgeCount === 0 ? (
              <AdmissionsEmptyState
                title="No applications yet"
                description="Create a new application, or change the intake filter."
                action={
                  canManageApplications ? (
                    <Button type="button" size="sm" onClick={() => setMode("new")}>
                      New application
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <IssmDataTable
                tableId="admissions-applications"
                mode="server"
                columnSort={false}
                preserveDataOnLoading
                rows={displayedApplications}
                columns={applicationColumns}
                getRowKey={(row) => row.id}
                defaultPageSize={25}
                pageSizeOptions={APPLICATIONS_PAGE_SIZES}
                serverTotal={liveTotal}
                serverPage={livePage}
                serverPageSize={livePageSize}
                serverSearch={liveFilters.search}
                loading={isBusy}
                hasActiveSearch={Boolean(liveFilters.search.trim()) || filterBadgeCount > 0}
                searchPlaceholder="Search name, mobile, or application ID…"
                emptyMessage="No applications match these filters."
                noMatchMessage="No applications matched your search or filters."
                onServerQueryChange={(query) => {
                  setMode("list");
                  const nextFilters = { ...liveFilters, search: query.search };
                  void loadApplicationsPage(nextFilters, query.page, query.pageSize, {
                    showPending: true,
                  });
                }}
                renderRow={(row) => {
                  const stage = {
                    currentStage: row.business_round_label ?? "—",
                    roundStatus: row.business_round_status ?? "—",
                    nextAction: row.business_next_action ?? "Open application journey",
                  };
                  const action = contextualRowAction(row);
                  return (
                    <>
                      <td>
                        <Link
                          href={`/admissions/applicants/${row.applicant_id}`}
                          className="block max-w-[10rem] truncate text-[12px] font-semibold text-[var(--issm-ink)] no-underline hover:underline"
                        >
                          {admissionApplicantDisplayName({
                            first_name: row.applicant_first_name,
                            middle_name: row.applicant_middle_name,
                            last_name: row.applicant_last_name,
                          })}
                        </Link>
                        <div className="mt-0.5">
                          <StatusBadge status={row.status} />
                        </div>
                      </td>
                      <td className="font-mono text-[11px]">{row.application_number}</td>
                      <td className="hidden max-w-[9rem] truncate text-[11px] md:table-cell">
                        {row.programme_code} · {row.programme_name}
                      </td>
                      <td className="hidden max-w-[8rem] truncate text-[11px] lg:table-cell">
                        {row.awarding_university_name || "—"}
                      </td>
                      <td className="text-[11px]">
                        <RoundStageChip label={stage.currentStage} />
                        <div className="mt-1 text-[10px] font-normal text-[var(--issm-muted)] sm:hidden">
                          {stage.roundStatus}
                        </div>
                      </td>
                      <td className="hidden text-[11px] sm:table-cell">{stage.roundStatus}</td>
                      <td className="hidden max-w-[10rem] lg:table-cell">
                        <span className="inline-flex rounded-[2px] border border-[var(--issm-brand)]/15 bg-[var(--issm-brand-soft)]/45 px-2 py-1 text-[11px] font-medium text-[var(--issm-navy)]">
                          {stage.nextAction}
                        </span>
                      </td>
                      <td className="hidden whitespace-nowrap text-[11px] lg:table-cell">
                        {formatDate(row.updated_at ?? row.submitted_at ?? row.created_at, timeZone)}
                      </td>
                      <td>
                        <div className="flex flex-nowrap items-center gap-1.5">
                          <Button
                            asChild
                            size="sm"
                            className="h-8 rounded-[2px] bg-[var(--issm-brand)] px-3 text-[11px] font-semibold text-white hover:bg-[var(--issm-brand-dark)]"
                          >
                            <Link href={`${BASE}/${row.id}`}>Open</Link>
                          </Button>
                          {action ? (
                            <Button
                              asChild
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[10px] font-medium text-[var(--issm-muted)] hover:text-[var(--issm-navy)]"
                            >
                              <Link href={action.href}>{action.label}</Link>
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </>
                  );
                }}
              />
            )}
          </AdmissionsSectionCard>
        </>
      ) : null}

      <AdmissionsDrawer
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        description="Academic scope, journey stage, and outcome filters."
        footer={
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setFiltersOpen(false);
                navigateWithFilters(clearAllFiltersHref);
              }}
            >
              Reset
            </Button>
            <Button
              type="submit"
              size="sm"
              form="applications-filters-form"
              disabled={isFilterPending}
             loading={isFilterPending} loadingLabel="Applying…">
              Apply filters
            </Button>
          </>
        }
      >
        <form
          id="applications-filters-form"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            setFiltersOpen(false);
            navigateWithFilters(
              hrefFor({
                cycleId: draftScope.cycleId,
                programmeId: draftScope.programmeId,
                offeringId: draftScope.offeringId,
                awardingUniversityId: draftScope.awardingUniversityId,
                intakeId: draftScope.offeringId
                  ? draftScope.intakeId
                  : String(formData.get("intakeId") ?? draftScope.intakeId),
                businessRound: String(formData.get("businessRound") ?? "ALL"),
                reachedRound: String(formData.get("reachedRound") ?? "ALL"),
                roundStatus: String(formData.get("roundStatus") ?? "ALL"),
                status: String(formData.get("status") ?? "ALL"),
                page: 1,
              }),
            );
          }}
        >
          <div>
            <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Academic
            </p>
            <div className="grid gap-3">
              <AdmissionsField id="scopeCycleId" label="Cycle">
                <select
                  id="scopeCycleId"
                  className={admissionsControlClassName}
                  value={draftScope.cycleId}
                  onChange={(event) => {
                    const cycleId = event.target.value;
                    const offeringStillValid =
                      draftScope.offeringId &&
                      openOfferings.some(
                        (offering) =>
                          offering.id === draftScope.offeringId &&
                          (!cycleId || offering.cycle_id === cycleId),
                      );
                    setDraftScope((prev) => ({
                      ...prev,
                      cycleId,
                      offeringId: offeringStillValid ? prev.offeringId : "",
                      intakeId: offeringStillValid ? prev.intakeId : "",
                    }));
                  }}
                >
                  <option value="">All cycles</option>
                  {liveCycles.map((cycle) => (
                    <option key={cycle.id} value={cycle.id}>
                      {cycle.code} · {cycle.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="scopeProgrammeId" label="Programme">
                <select
                  id="scopeProgrammeId"
                  className={admissionsControlClassName}
                  value={draftScope.programmeId}
                  onChange={(event) => {
                    const programmeId = event.target.value;
                    const programme = liveProgrammes.find((row) => row.id === programmeId) ?? null;
                    const offeringStillValid =
                      draftScope.offeringId &&
                      openOfferings.some(
                        (offering) =>
                          offering.id === draftScope.offeringId &&
                          (!programme || offering.programme_code === programme.code),
                      );
                    setDraftScope((prev) => ({
                      ...prev,
                      programmeId,
                      offeringId: offeringStillValid ? prev.offeringId : "",
                      intakeId: offeringStillValid ? prev.intakeId : "",
                    }));
                  }}
                >
                  <option value="">All programmes</option>
                  {liveProgrammes.map((programme) => (
                    <option key={programme.id} value={programme.id}>
                      {programme.code} · {programme.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="scopeOfferingId" label="Offering">
                <select
                  id="scopeOfferingId"
                  className={admissionsControlClassName}
                  value={draftScope.offeringId}
                  onChange={(event) => {
                    const offeringId = event.target.value;
                    const offering = openOfferings.find((row) => row.id === offeringId) ?? null;
                    const programme =
                      offering &&
                      liveProgrammes.find((row) => row.code === offering.programme_code);
                    setDraftScope((prev) => ({
                      ...prev,
                      offeringId,
                      cycleId: offering?.cycle_id || prev.cycleId,
                      intakeId: offering?.intake_id || "",
                      programmeId: programme?.id || prev.programmeId,
                    }));
                  }}
                >
                  <option value="">All offerings</option>
                  {draftScopedOfferings.map((offering) => (
                    <option key={offering.id} value={offering.id}>
                      {offering.label}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="scopeAwardingUniversityId" label="Awarding University">
                <select
                  id="scopeAwardingUniversityId"
                  className={admissionsControlClassName}
                  value={draftScope.awardingUniversityId}
                  onChange={(event) => {
                    setDraftScope((prev) => ({
                      ...prev,
                      awardingUniversityId: event.target.value,
                    }));
                  }}
                >
                  <option value="">All Universities</option>
                  <option value="NONE">University Not Set</option>
                  {awardingUniversities.map((university) => (
                    <option key={university.id} value={university.id}>
                      {university.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="intakeId" label="Intake">
                <select
                  id="intakeId"
                  name="intakeId"
                  value={draftScope.intakeId}
                  className={admissionsControlClassName}
                  disabled={Boolean(draftScope.offeringId)}
                  onChange={(event) => {
                    setDraftScope((prev) => ({
                      ...prev,
                      intakeId: event.target.value,
                      offeringId: "",
                    }));
                  }}
                >
                  <option value="">All intakes</option>
                  {(draftScope.cycleId
                    ? liveIntakes.filter((intake) => intake.admission_cycle_id === draftScope.cycleId)
                    : liveIntakes
                  ).map((intake) => (
                    <option key={intake.id} value={intake.id}>
                      {intake.code} · {intake.name}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
            </div>
          </div>

          <div>
            <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Journey
            </p>
            <div className="grid gap-3">
              <AdmissionsField id="businessRound" label="Current round">
                <select
                  id="businessRound"
                  name="businessRound"
                  defaultValue={filters.businessRound}
                  className={admissionsControlClassName}
                >
                  <option value="ALL">All rounds</option>
                  {ADMISSION_BUSINESS_ROUNDS.filter((round) => round !== "APPLICATION").map(
                    (round) => (
                      <option key={round} value={round}>
                        {ADMISSION_BUSINESS_ROUND_LABELS[round]}
                      </option>
                    ),
                  )}
                </select>
              </AdmissionsField>
              <AdmissionsField id="roundStatus" label="Round status">
                <select
                  id="roundStatus"
                  name="roundStatus"
                  defaultValue={filters.roundStatus}
                  className={admissionsControlClassName}
                >
                  <option value="ALL">All statuses</option>
                  {BUSINESS_ROUND_STATUS_FILTERS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
              <AdmissionsField id="reachedRound" label="Reached round">
                <select
                  id="reachedRound"
                  name="reachedRound"
                  defaultValue={filters.reachedRound}
                  className={admissionsControlClassName}
                >
                  <option value="ALL">Any</option>
                  {ADMISSION_BUSINESS_ROUNDS.map((round) => (
                    <option key={round} value={round}>
                      {ADMISSION_BUSINESS_ROUND_LABELS[round]}
                    </option>
                  ))}
                </select>
              </AdmissionsField>
            </div>
          </div>

          <div>
            <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Outcome
            </p>
            <AdmissionsField id="status" label="Application status">
              <select
                id="status"
                name="status"
                defaultValue={filters.status}
                className={admissionsControlClassName}
              >
                <option value="ALL">All</option>
                {ADMISSION_APPLICATION_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {ADMISSION_APPLICATION_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </AdmissionsField>
          </div>
        </form>
      </AdmissionsDrawer>
    </div>
  );
}
