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
import { ChevronDown, Filter, Inbox, Plus, Search } from "lucide-react";
import { DataTablePagination, TableHeaderFilter } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createApplicantAction,
  type AdmissionsCrmActionResult,
} from "@/server/actions/admissions-applications";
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
  AdmissionsDataTable,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatCard,
  AdmissionsStatusBadge,
  admissionsControlClassName,
  toneForApplicationStatus,
} from "@/components/admissions/ui";
import { formatAdmissionDate } from "@/lib/admissions/display-datetime";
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
};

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
  { href: "/admissions/integrations", label: "Integrations", hint: "Website & channel intake" },
  { href: `${BASE}/forms`, label: "Forms", hint: "Public application forms" },
  { href: `${BASE}?mode=new`, label: "Manual entry", hint: "Create a draft application" },
  { href: `${BASE}/import`, label: "Import", hint: "CSV / XLSX bulk import" },
  { href: `${BASE}/intake-inbox`, label: "Intake inbox", hint: "Failed mapping retries" },
] as const;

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
  searchedApplicants,
  institutionId,
  campusLabel: initialCampusLabel = "",
  canManageApplications,
  configured,
  loadError,
  roleLabel,
  scopeLabel,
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
  const [pendingRoundStatus, setPendingRoundStatus] = useState<string | null>(null);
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
  const [createApplicantOpen, setCreateApplicantOpen] = useState(false);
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
  const applicationsKey = useMemo(
    () => applications.map((row) => row.id).join("|"),
    [applications],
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
      ].join("|"),
    [
      analyticsScope?.cycleId,
      analyticsScope?.programmeId,
      analyticsScope?.offeringId,
      analyticsScope?.intakeId,
      analyticsScope?.awardingUniversityId,
    ],
  );
  const [deferredAnalyticsKey, setDeferredAnalyticsKey] = useState(analyticsScopeKey);

  const liveAnalytics =
    analytics ??
    (deferredAnalyticsKey === analyticsScopeKey ? deferredAnalytics : null);

  const displayedApplications = useMemo(() => {
    if (journeyKey !== applicationsKey) return applications;
    return applications.map((row) => {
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
  }, [applications, applicationsKey, journeyById, journeyKey]);

  useEffect(() => {
    const needsServerJourney =
      filters.businessRound !== "ALL" ||
      filters.reachedRound !== "ALL" ||
      filters.roundStatus !== "ALL";
    if (needsServerJourney || applications.length === 0) return;

    let cancelled = false;
    void (async () => {
      const result = await enrichApplicationsJourneyAction(
        applications.map((row) => ({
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
  }, [applications, applicationsKey, filters.businessRound, filters.reachedRound, filters.roundStatus]);

  useEffect(() => {
    if (!deferAnalytics || !configured || analytics) return;
    if (!analyticsScope) return;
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
    deferAnalytics,
  ]);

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

  function navigateWithFilters(href: string, optimistic?: { roundStatus?: string }) {
    if (optimistic?.roundStatus != null) {
      setPendingRoundStatus(optimistic.roundStatus);
    }
    startFilterTransition(() => {
      router.push(href);
    });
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
      cycleId: filters.cycleId,
      programmeId: filters.programmeId,
      offeringId: filters.offeringId,
      awardingUniversityId: filters.awardingUniversityId,
      intakeId: filters.intakeId,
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
    () => liveProgrammes.find((programme) => programme.id === filters.programmeId) ?? null,
    [filters.programmeId, liveProgrammes],
  );

  const scopedOfferings = useMemo(() => {
    return openOfferings.filter((offering) => {
      if (filters.cycleId && offering.cycle_id !== filters.cycleId) return false;
      if (filters.intakeId && offering.intake_id !== filters.intakeId) return false;
      if (selectedProgramme && offering.programme_code !== selectedProgramme.code) {
        return false;
      }
      return true;
    });
  }, [filters.cycleId, filters.intakeId, openOfferings, selectedProgramme]);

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
      cycleId: filters.cycleId || undefined,
      programmeId: filters.programmeId || undefined,
      intakeId: filters.intakeId || undefined,
      offeringId: filters.offeringId || undefined,
      awardingUniversityId: filters.awardingUniversityId || undefined,
    }),
    [
      filters.awardingUniversityId,
      filters.cycleId,
      filters.intakeId,
      filters.offeringId,
      filters.programmeId,
    ],
  );

  const [createApplicantResult, createApplicantFormAction, createApplicantPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await createApplicantAction(formData);
      if (result.ok && result.id) {
        setCreateApplicantOpen(false);
        setSelectedApplicant({
          id: result.id,
          institution_id: institutionId,
          user_id: null,
          first_name: String(formData.get("firstName") ?? ""),
          middle_name: String(formData.get("middleName") ?? "") || null,
          last_name: String(formData.get("lastName") ?? ""),
          email: String(formData.get("email") ?? ""),
          mobile: String(formData.get("mobile") ?? ""),
          alternate_mobile: String(formData.get("alternateMobile") ?? "") || null,
          date_of_birth: String(formData.get("dateOfBirth") ?? "") || null,
          status: "ACTIVE",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          created_by: null,
          updated_by: null,
        });
      }
      return result;
    },
    null,
  );
  useActionResultToast(createApplicantResult);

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

  function hrefFor(next: Partial<WorkspaceFilters> & { page?: number; mode?: "list" | "new" }) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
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
    if (next.mode === "new" || (mode === "new" && next.mode !== "list")) {
      params.set("mode", "new");
    }
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  }

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<WorkspaceFilters> }> = [];
    if (filters.cycleId) {
      const cycle = liveCycles.find((row) => row.id === filters.cycleId);
      chips.push({
        key: "cycleId",
        label: `Cycle: ${cycle?.code ?? "Selected"}`,
        clear: { cycleId: "", offeringId: "", intakeId: "" },
      });
    }
    if (filters.programmeId) {
      const programme = liveProgrammes.find((row) => row.id === filters.programmeId);
      chips.push({
        key: "programmeId",
        label: `Programme: ${programme?.code ?? "Selected"}`,
        clear: { programmeId: "", offeringId: "" },
      });
    }
    if (filters.offeringId) {
      const offering = openOfferings.find((row) => row.id === filters.offeringId);
      chips.push({
        key: "offeringId",
        label: `Offering: ${offering?.label ?? "Selected"}`,
        clear: { offeringId: "", intakeId: "" },
      });
    }
    if (filters.intakeId && !filters.offeringId) {
      const intake = liveIntakes.find((row) => row.id === filters.intakeId);
      chips.push({
        key: "intakeId",
        label: `Intake: ${intake?.code ?? "Selected"}`,
        clear: { intakeId: "" },
      });
    }
    if (filters.awardingUniversityId) {
      const university = awardingUniversities.find(
        (row) => row.id === filters.awardingUniversityId,
      );
      chips.push({
        key: "awardingUniversityId",
        label: `University: ${
          filters.awardingUniversityId === "NONE"
            ? "University Not Set"
            : (university?.name ?? "Selected")
        }`,
        clear: { awardingUniversityId: "" },
      });
    }
    if (filters.businessRound && filters.businessRound !== "ALL") {
      chips.push({
        key: "businessRound",
        label: `Round: ${ADMISSION_BUSINESS_ROUND_LABELS[filters.businessRound as AdmissionBusinessRoundId] ?? filters.businessRound}`,
        clear: { businessRound: "ALL" },
      });
    }
    if (filters.reachedRound && filters.reachedRound !== "ALL") {
      chips.push({
        key: "reachedRound",
        label: `Reached: ${ADMISSION_BUSINESS_ROUND_LABELS[filters.reachedRound as AdmissionBusinessRoundId] ?? filters.reachedRound}`,
        clear: { reachedRound: "ALL" },
      });
    }
    if (filters.roundStatus && filters.roundStatus !== "ALL") {
      chips.push({
        key: "roundStatus",
        label: `Round status: ${filters.roundStatus}`,
        clear: { roundStatus: "ALL" },
      });
    }
    if (filters.status && filters.status !== "ALL") {
      chips.push({
        key: "status",
        label: `Outcome: ${ADMISSION_APPLICATION_STATUS_LABELS[filters.status as AdmissionApplicationStatus] ?? filters.status}`,
        clear: { status: "ALL" },
      });
    }
    return chips;
  }, [awardingUniversities, filters, liveCycles, liveIntakes, liveProgrammes, openOfferings]);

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
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const creating = mode === "new";
  const overview = liveAnalytics?.overview;
  const seatHealth = liveAnalytics?.seatHealth;
  const funnel = liveAnalytics?.funnel ?? [];
  const processQueue = liveAnalytics?.processQueue ?? [];
  const roundStatusValue =
    pendingRoundStatus != null && pendingRoundStatus !== filters.roundStatus
      ? pendingRoundStatus
      : filters.roundStatus;

  return (
    <div className="max-w-full min-w-0 space-y-3 overflow-x-hidden">
      <AdmissionsPageHeader
        title="Applications"
        description={scopeLabel}
        size="compact"
        meta={
          <span className="text-[11px] text-[var(--issm-muted)]">{roleLabel}</span>
        }
      />

      <div className="space-y-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-2.5 shadow-[var(--issm-shadow-soft)]">
        <form
          className="relative w-full"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            navigateWithFilters(
              hrefFor({
                search: String(formData.get("search") ?? ""),
                page: 1,
                mode: "list",
              }),
            );
            setMode("list");
          }}
        >
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--issm-muted)]"
            aria-hidden
          />
          <Input
            id="header-search"
            name="search"
            defaultValue={filters.search}
            placeholder="Search name, mobile, or application ID…"
            className="h-9 w-full pl-8 text-[12px]"
          />
        </form>
        <div
          className={`grid gap-2 ${
            canManageApplications ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          <Button
            type="button"
            size="sm"
            variant={filtersOpen || filterBadgeCount > 0 ? "default" : "outline"}
            className="h-9 w-full justify-center"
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
          <div className="relative" ref={intakeRef}>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9 w-full justify-center"
              onClick={() => setIntakeOpen((open) => !open)}
              aria-expanded={intakeOpen}
              aria-haspopup="menu"
            >
              <Inbox className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Intake
              <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden />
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
              variant={creating ? "outline" : "default"}
              className="h-9 w-full justify-center px-2"
              aria-label={creating ? "Back to list" : "New application"}
              onClick={() => {
                setSelectedApplicant(null);
                setCreateApplicantOpen(false);
                if (creating) {
                  setMode("list");
                  router.push(hrefFor({ mode: "list", applicantSearch: "" }));
                } else {
                  setMode("new");
                  router.push(hrefFor({ mode: "new" }));
                }
              }}
            >
              {creating ? (
                "Back"
              ) : (
                <>
                  <Plus className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="ml-1 hidden min-[380px]:inline">New</span>
                </>
              )}
            </Button>
          ) : null}
        </div>
      </div>

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before managing applications."
        />
      ) : null}

      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load applications"
          description="Applications could not be loaded. Check your connection and try again."
          onRetry={() => router.refresh()}
        />
      ) : null}

      {!creating && liveAnalytics ? (
        <div
          className="grid grid-cols-2 items-stretch gap-2 sm:grid-cols-3 xl:grid-cols-6"
          aria-busy={isFilterPending || undefined}
        >
          <AdmissionsStatCard
            label="Applications"
            value={overview?.applications ?? 0}
            href={hrefFor({
              businessRound: "ALL",
              reachedRound: "ALL",
              roundStatus: "ALL",
              status: "ALL",
              page: 1,
            })}
            tone="brand"
            className="!py-2.5"
          />
          <AdmissionsStatCard
            label="Active in journey"
            value={overview?.activeInJourney ?? 0}
            href={hrefFor({
              status: "SUBMITTED",
              businessRound: "ALL",
              reachedRound: "ALL",
              roundStatus: "ALL",
              page: 1,
            })}
            className="!py-2.5"
          />
          <AdmissionsStatCard
            label="Confirmed"
            value={overview?.confirmed ?? 0}
            href={hrefFor({
              businessRound: "CONFIRMED",
              status: "ALL",
              reachedRound: "ALL",
              roundStatus: "ALL",
              page: 1,
            })}
            tone="success"
            className="!py-2.5"
          />
          <AdmissionsStatCard
            label="Capacity"
            value={seatHealth?.seatCapacity ?? "—"}
            href={appendScopeToHref("/admissions/confirmed", academicScope)}
            hint={
              filters.awardingUniversityId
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
            hint={filters.awardingUniversityId ? "Offering-wide" : "Seats left"}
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
      ) : null}

      {!creating && funnel.length > 0 ? (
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

      {!creating && processQueue.length > 0 ? (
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

      {creating && canManageApplications ? (
        <AdmissionsSectionCard
          title="New application"
          description="Search for an existing applicant first. Create a new applicant only when no match exists."
        >
          <div className="space-y-5">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const value = new FormData(form).get("applicantSearch");
                router.push(
                  hrefFor({
                    applicantSearch: typeof value === "string" ? value : "",
                    mode: "new",
                  }),
                );
                setMode("new");
              }}
            >
              <AdmissionsField
                id="applicantSearch"
                label="Search applicant"
                className="min-w-0 w-full basis-full sm:min-w-[240px] sm:w-auto sm:flex-1"
                help="Name, email, or mobile"
              >
                <Input
                  id="applicantSearch"
                  name="applicantSearch"
                  defaultValue={filters.applicantSearch}
                  placeholder="e.g. 98765 or name@email.com"
                />
              </AdmissionsField>
              <Button type="submit" variant="outline" size="sm">
                Search
              </Button>
            </form>

            {filters.applicantSearch ? (
              <div className="space-y-3">
                <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">Matching applicants</p>
                {searchedApplicants.length === 0 ? (
                  <AdmissionsEmptyState
                    title="No matching applicants"
                    description="No ACTIVE applicants match this search. Create a new applicant to continue."
                    className="py-5"
                  />
                ) : (
                  <ul className="m-0 divide-y divide-[var(--issm-line)] rounded-lg border border-[var(--issm-line)] p-0">
                    {searchedApplicants.map((applicant) => (
                      <li
                        key={applicant.id}
                        className="flex list-none flex-wrap items-center justify-between gap-3 px-3 py-2"
                      >
                        <div>
                          <p className="m-0 font-semibold">
                            {admissionApplicantDisplayName(applicant)}
                          </p>
                          <p className="m-0 text-sm text-[var(--issm-muted)]">
                            {applicant.email} · {applicant.mobile}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={selectedApplicant?.id === applicant.id ? "default" : "outline"}
                          onClick={() => {
                            setSelectedApplicant(applicant);
                            setCreateApplicantOpen(false);
                          }}
                        >
                          Use existing
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCreateApplicantOpen(true);
                    setSelectedApplicant(null);
                  }}
                >
                  Create new applicant
                </Button>
              </div>
            ) : (
              <p className="m-0 text-sm text-[var(--issm-muted)]">
                Enter a search term to look up existing applicants before creating a new identity.
              </p>
            )}

            {createApplicantOpen ? (
              <form data-issm-confirm="save"
                action={createApplicantFormAction}
                className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 p-4"
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <p className="m-0 font-semibold">Create applicant</p>
                <div className="grid gap-3 md:grid-cols-3">
                  <AdmissionsField id="firstName" label="First name" required>
                    <Input id="firstName" name="firstName" required />
                  </AdmissionsField>
                  <AdmissionsField id="middleName" label="Middle name">
                    <Input id="middleName" name="middleName" />
                  </AdmissionsField>
                  <AdmissionsField id="lastName" label="Last name" required>
                    <Input id="lastName" name="lastName" required />
                  </AdmissionsField>
                  <AdmissionsField id="email" label="Email" required>
                    <Input id="email" name="email" type="email" required />
                  </AdmissionsField>
                  <AdmissionsField id="mobile" label="Mobile" required>
                    <Input id="mobile" name="mobile" required />
                  </AdmissionsField>
                  <AdmissionsField id="alternateMobile" label="Alternate mobile">
                    <Input id="alternateMobile" name="alternateMobile" />
                  </AdmissionsField>
                  <AdmissionsField id="dateOfBirth" label="Date of birth">
                    <Input id="dateOfBirth" name="dateOfBirth" type="date" />
                  </AdmissionsField>
                </div>
                {createApplicantResult && !createApplicantResult.ok ? (
                  <AdmissionsErrorState
                    title="Could not create applicant"
                    description={createApplicantResult.message}
                  />
                ) : null}
                <Button type="submit" size="sm" disabled={createApplicantPending}>
                  {createApplicantPending ? "Saving…" : "Save applicant"}
                </Button>
              </form>
            ) : null}

            {selectedApplicant ? (
              <form data-issm-confirm="save"
                action={createAppFormAction}
                className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 p-4"
              >
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="applicantId" value={selectedApplicant.id} />
                <input type="hidden" name="firstName" value={selectedApplicant.first_name} />
                <input type="hidden" name="lastName" value={selectedApplicant.last_name} />
                <input type="hidden" name="mobile" value={selectedApplicant.mobile} />
                <input type="hidden" name="email" value={selectedApplicant.email} />
                <input type="hidden" name="submit" value="false" />
                <p className="m-0 font-semibold">
                  Create draft for {admissionApplicantDisplayName(selectedApplicant)}
                </p>
                <p className="m-0 text-sm text-[var(--issm-muted)]">
                  {selectedApplicant.email} · {selectedApplicant.mobile}
                </p>
                <AdmissionsField id="applicationCampus" label="Campus">
                  <p
                    id="applicationCampus"
                    className="m-0 text-sm font-semibold"
                    data-campus-readonly="true"
                  >
                    {campusLabel || "—"}
                  </p>
                </AdmissionsField>
                <AdmissionsField id="admissionProgramOfferingId" label="Programme offering" required>
                  <select
                    id="admissionProgramOfferingId"
                    name="admissionProgramOfferingId"
                    required
                    className={admissionsControlClassName}
                    value={createOfferingId}
                    onChange={(event) => setCreateOfferingId(event.target.value)}
                  >
                    <option value="" disabled>
                      Select an OPEN offering
                    </option>
                    {(scopedOfferings.length > 0 ? scopedOfferings : openOfferings).map(
                      (offering) => (
                        <option key={offering.id} value={offering.id}>
                          {offering.label}
                        </option>
                      ),
                    )}
                  </select>
                </AdmissionsField>
                <AdmissionsField id="awardingUniversityId" label="Awarding University">
                  {createOfferingId && createUniversityOptions.length === 0 ? (
                    <p className="m-0 text-sm text-amber-800">
                      No ACTIVE awarding universities are mapped to this offering. Configure them
                      in Admissions Setup before creating an application.
                    </p>
                  ) : (
                    <select
                      id="awardingUniversityId"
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
                        <option value="">
                          Optional — assign at confirmation
                        </option>
                      ) : null}
                      {createUniversityOptions.map((row) => (
                        <option key={row.awardingUniversityId} value={row.awardingUniversityId}>
                          {row.name}
                        </option>
                      ))}
                    </select>
                  )}
                </AdmissionsField>
                {openOfferings.length === 0 ? (
                  <p className="m-0 text-sm text-[var(--issm-muted)]">
                    No OPEN programme offerings are available. Open an offering in Admissions Setup
                    first.
                  </p>
                ) : null}
                {createAppResult && !createAppResult.ok ? (
                  <AdmissionsErrorState
                    title="Could not create application"
                    description={createAppResult.message}
                  />
                ) : null}
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    createAppPending ||
                    openOfferings.length === 0 ||
                    !createOfferingId ||
                    createUniversityOptions.length === 0
                  }
                >
                  {createAppPending ? "Creating…" : "Create draft application"}
                </Button>
              </form>
            ) : null}
          </div>
        </AdmissionsSectionCard>
      ) : null}

      {!creating ? (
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
            title="Applications"
            description={isFilterPending ? "Updating results…" : undefined}
          >
            {displayedApplications.length === 0 ? (
              <AdmissionsEmptyState
                title="No applications match these filters"
                description="Adjust filters or create a new application to get started."
                action={
                  canManageApplications ? (
                    <Button type="button" size="sm" onClick={() => setMode("new")}>
                      New application
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <AdmissionsDataTable
                stickyHeader
                cards={displayedApplications.map((row) => {
                  const stage = {
                    currentStage: row.business_round_label ?? "—",
                    roundStatus: row.business_round_status ?? "—",
                    nextAction: row.business_next_action ?? "Open application journey",
                  };
                  const action = contextualRowAction(row);
                  const name = admissionApplicantDisplayName({
                    first_name: row.applicant_first_name,
                    middle_name: row.applicant_middle_name,
                    last_name: row.applicant_last_name,
                  });
                  return (
                    <li
                      key={row.id}
                      className="min-w-0 rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3.5 shadow-[var(--issm-shadow-soft)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="m-0 truncate text-[15px] font-bold leading-tight text-[var(--issm-ink)]">
                            {name}
                          </p>
                          <p className="m-0 mt-1 font-mono text-[10px] tracking-wide text-[var(--issm-muted)]">
                            {row.application_number}
                          </p>
                        </div>
                        <StatusBadge status={row.status} />
                      </div>

                      <div className="mt-3 space-y-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/70 p-2.5">
                        <div className="min-w-0">
                          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                            Programme
                          </p>
                          <p className="m-0 mt-0.5 truncate text-[12px] font-medium text-[var(--issm-ink)]">
                            {row.programme_code} — {row.programme_name}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                            Round
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <RoundStageChip label={stage.currentStage} />
                            {stage.roundStatus !== "—" ? (
                              <span className="inline-flex rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2 py-1 text-[10px] font-semibold text-[var(--issm-muted)]">
                                {stage.roundStatus}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="min-w-0 rounded-md border border-[var(--issm-brand)]/15 bg-[var(--issm-brand-soft)]/50 px-2.5 py-2">
                          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                            Next action
                          </p>
                          <p className="m-0 mt-0.5 text-[12px] font-semibold text-[var(--issm-navy)]">
                            {stage.nextAction}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button asChild size="sm" className="h-11 min-w-[5.5rem]">
                          <Link href={`${BASE}/${row.id}`}>Open</Link>
                        </Button>
                        {action ? (
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-11 border-[var(--issm-brand)]/30 bg-[var(--issm-brand-soft)]/40"
                          >
                            <Link href={action.href}>{action.label}</Link>
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              >
                <thead>
                  <tr>
                    <th>Applicant</th>
                    <th>App ID</th>
                    <th className="hidden md:table-cell">Programme</th>
                    <th className="hidden lg:table-cell">Awarding University</th>
                    <th className="hidden xl:table-cell">Owner</th>
                    <th>Current Round</th>
                    <th className="hidden sm:table-cell">
                      <TableHeaderFilter
                        label="Round Status"
                        value={roundStatusValue}
                        options={BUSINESS_ROUND_STATUS_FILTERS.map((status) => ({
                          value: status,
                          label: status,
                        }))}
                        onChange={(value) => {
                          navigateWithFilters(hrefFor({ roundStatus: value, page: 1 }), {
                            roundStatus: value,
                          });
                        }}
                      />
                    </th>
                    <th className="hidden lg:table-cell">Next Action</th>
                    <th className="hidden lg:table-cell">Last Activity</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedApplications.map((row) => {
                    const stage = {
                      currentStage: row.business_round_label ?? "—",
                      roundStatus: row.business_round_status ?? "—",
                      nextAction: row.business_next_action ?? "Open application journey",
                    };
                    const action = contextualRowAction(row);
                    return (
                      <tr key={row.id}>
                        <td>
                          <Link
                            href={`/admissions/applicants/${row.applicant_id}`}
                            className="block max-w-[10rem] truncate font-semibold text-[var(--issm-ink)] no-underline hover:underline"
                          >
                            {admissionApplicantDisplayName({
                              first_name: row.applicant_first_name,
                              middle_name: row.applicant_middle_name,
                              last_name: row.applicant_last_name,
                            })}
                          </Link>
                          <div className="mt-0.5 md:hidden">
                            <StatusBadge status={row.status} />
                          </div>
                        </td>
                        <td className="font-mono text-[11px]">{row.application_number}</td>
                        <td className="hidden max-w-[9rem] truncate text-[11px] md:table-cell">
                          {row.programme_code} — {row.programme_name}
                        </td>
                        <td className="hidden max-w-[8rem] truncate text-[11px] lg:table-cell">
                          {row.awarding_university_name || "—"}
                        </td>
                        <td className="hidden text-[11px] text-[var(--issm-muted)] xl:table-cell">
                          —
                        </td>
                        <td className="text-[11px]">
                          <RoundStageChip label={stage.currentStage} />
                          <div className="mt-1 text-[10px] font-normal text-[var(--issm-muted)] sm:hidden">
                            {stage.roundStatus}
                          </div>
                        </td>
                        <td className="hidden text-[11px] sm:table-cell">{stage.roundStatus}</td>
                        <td className="hidden max-w-[10rem] lg:table-cell">
                          <span className="inline-flex rounded-md border border-[var(--issm-brand)]/15 bg-[var(--issm-brand-soft)]/45 px-2 py-1 text-[11px] font-medium text-[var(--issm-navy)]">
                            {stage.nextAction}
                          </span>
                        </td>
                        <td className="hidden whitespace-nowrap text-[11px] lg:table-cell">
                          {formatDate(row.updated_at ?? row.submitted_at ?? row.created_at, timeZone)}
                        </td>
                        <td>
                          <div className="flex flex-nowrap items-center gap-1">
                            <Button asChild size="sm">
                              <Link href={`${BASE}/${row.id}`}>Open</Link>
                            </Button>
                            {action ? (
                              <Button
                                asChild
                                size="sm"
                                variant="outline"
                                className="border-[var(--issm-brand)]/30 bg-[var(--issm-brand-soft)]/40"
                              >
                                <Link href={action.href}>{action.label}</Link>
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </AdmissionsDataTable>
            )}
            <DataTablePagination
              className="mt-3"
              page={page}
              totalPages={totalPages}
              total={total}
              getPageHref={(nextPage) => hrefFor({ page: nextPage })}
              alwaysShow
            />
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
            >
              {isFilterPending ? "Applying…" : "Apply filters"}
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
                      {cycle.code} — {cycle.name}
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
                      {programme.code} — {programme.name}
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
                      {intake.code} — {intake.name}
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
