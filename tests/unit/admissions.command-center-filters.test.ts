import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canAssignAdmissionsCrmTask,
  canManageAdmissionsLeadOps,
  canManageAdmissionsTeam,
  canViewAdmissionsReports,
} from "@/lib/admissions/access";
import {
  buildBusinessFunnelStages,
  countBusinessFunnelFromSnapshots,
  countBusinessOverviewFromSnapshots,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";
import {
  applicationAgeClockAt,
  applicationConfirmationEventAt,
  applicationSubmissionEventAt,
  applyCommandCenterPopulation,
  COMMAND_CENTER_DEFAULT_DATE_PRESET,
  commandCenterFilterChips,
  commandCenterFilterCount,
  commandCenterFiltersHref,
  commandCenterListSuppressions,
  EMPTY_COMMAND_CENTER_FILTERS,
  hasAdvancedCommandCenterFilters,
  isCommandCenterFilterEmpty,
  isLatestNavigation,
  parseCommandCenterFilters,
  retainAllowedIds,
  visibleCommandCenterFunnelStages,
  withCommandCenterFilters,
  withoutCommandCenterFilterValue,
  type CommandCenterApplicationRow,
  type CommandCenterLeadRow,
} from "@/lib/admissions/command-center-filters";

const PROGRAMME_A = "11111111-1111-4111-8111-111111111111";
const PROGRAMME_B = "22222222-2222-4222-8222-222222222222";
const COUNSELLOR_A = "33333333-3333-4333-8333-333333333333";
const COUNSELLOR_B = "44444444-4444-4444-8444-444444444444";

function emptyOptions() {
  return {
    cycles: [],
    programmes: [],
    counsellors: [],
    sources: [],
    vendors: [],
    leadStatuses: [],
    stages: [],
    applicationStatuses: [],
    outcomes: [],
  };
}

function lead(overrides: Partial<CommandCenterLeadRow> = {}): CommandCenterLeadRow {
  return {
    id: "lead-1",
    status: "NEW",
    source: "WEBSITE",
    primarySourceId: null,
    assignedToUserId: COUNSELLOR_A,
    programmeId: PROGRAMME_A,
    offeringId: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    convertedApplicationId: null,
    nextFollowUpAt: null,
    ...overrides,
  };
}

function application(overrides: Partial<CommandCenterApplicationRow> = {}): CommandCenterApplicationRow {
  return {
    id: "app-1",
    status: "SUBMITTED",
    programmeId: PROGRAMME_A,
    cycleId: null,
    createdAt: "2026-10-02T00:00:00.000Z",
    submittedAt: "2026-10-03T00:00:00.000Z",
    confirmedAt: null,
    currentRound: "ROUND_2_INTERVIEW",
    confirmationStatus: null,
    ...overrides,
  };
}

function snapshot(overrides: Partial<BusinessJourneySnapshot> = {}): BusinessJourneySnapshot {
  return {
    applicationStatus: "SUBMITTED",
    documentsState: "INCOMPLETE",
    eligibilityStatus: null,
    assessmentState: "pending",
    interviewState: "pending",
    counsellorDiscussionStatus: null,
    selectionDecision: null,
    feeDiscussionStatus: null,
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
    ...overrides,
  };
}

describe("command center filters", () => {
  it("parses multi-value URL params and ignores unknown statuses", () => {
    const filters = parseCommandCenterFilters({
      cycleId: [PROGRAMME_A, "not-a-uuid"],
      source: "website,phone",
      leadStatus: ["NEW", "NOT_A_STATUS"],
      unassigned: "1",
      datePreset: "LAST_7_DAYS",
    });
    expect(filters.cycleIds).toEqual([PROGRAMME_A]);
    expect(filters.sources).toEqual(["WEBSITE", "PHONE"]);
    expect(filters.leadStatuses).toEqual(["NEW"]);
    expect(filters.unassigned).toBe(true);
    expect(filters.datePreset).toBe("LAST_7_DAYS");
    expect(isCommandCenterFilterEmpty(filters)).toBe(false);
    // Default 7-day window does not count toward the chip total.
    expect(commandCenterFilterCount(filters)).toBe(5);
  });

  it("keeps an empty filter off the dashboard URL", () => {
    expect(commandCenterFiltersHref("/admissions/dashboard", parseCommandCenterFilters({}))).toBe(
      "/admissions/dashboard",
    );
  });

  it("defaults an empty filter to the last 7 days and does not count that window", () => {
    const filters = parseCommandCenterFilters({});
    expect(filters.datePreset).toBe("LAST_7_DAYS");
    expect(filters.datePreset).toBe(COMMAND_CENTER_DEFAULT_DATE_PRESET);
    expect(EMPTY_COMMAND_CENTER_FILTERS.datePreset).toBe("LAST_7_DAYS");
    expect(isCommandCenterFilterEmpty(filters)).toBe(true);
    expect(commandCenterFilterCount(filters)).toBe(0);
    expect(commandCenterFilterChips(filters, emptyOptions()).some((chip) => chip.param === "datePreset")).toBe(
      false,
    );
  });

  it("keeps explicit All time unbounded and counts it as an active filter", () => {
    const filters = parseCommandCenterFilters({ datePreset: "ALL" });
    expect(filters.datePreset).toBe("ALL");
    expect(isCommandCenterFilterEmpty(filters)).toBe(false);
    expect(hasAdvancedCommandCenterFilters(filters)).toBe(false);
    expect(commandCenterFilterCount(filters)).toBe(1);
    expect(commandCenterFiltersHref("/admissions/dashboard", filters)).toBe(
      "/admissions/dashboard?datePreset=ALL",
    );
    expect(commandCenterListSuppressions(filters).leadCreated).toBe(false);
    expect(commandCenterFilterChips(filters, emptyOptions()).map((chip) => chip.label)).toEqual(["All time"]);
  });

  it("treats date-only windows as non-advanced so stock KPIs stay institution-wide", () => {
    const thirty = parseCommandCenterFilters({ datePreset: "LAST_30_DAYS" });
    expect(isCommandCenterFilterEmpty(thirty)).toBe(false);
    expect(hasAdvancedCommandCenterFilters(thirty)).toBe(false);
    const withProgramme = parseCommandCenterFilters({
      datePreset: "LAST_7_DAYS",
      programmeId: PROGRAMME_A,
    });
    expect(hasAdvancedCommandCenterFilters(withProgramme)).toBe(true);
  });

  it("restores the 7-day default when the date chip is cleared", () => {
    const allTime = parseCommandCenterFilters({ datePreset: "ALL" });
    const cleared = withoutCommandCenterFilterValue(allTime, "datePreset", "ALL");
    expect(cleared.datePreset).toBe("LAST_7_DAYS");
    expect(isCommandCenterFilterEmpty(cleared)).toBe(true);
    expect(commandCenterFiltersHref("/admissions/dashboard", EMPTY_COMMAND_CENTER_FILTERS)).toBe(
      "/admissions/dashboard",
    );
  });

  it("cancel semantics: clearing a draft does not change applied filters until remove is called", () => {
    const applied = parseCommandCenterFilters({ source: "WEBSITE", leadStatus: "NEW" });
    const draft = { ...applied, sources: [], leadStatuses: [] as typeof applied.leadStatuses };
    expect(applied.sources).toEqual(["WEBSITE"]);
    expect(draft.sources).toEqual([]);
    expect(withoutCommandCenterFilterValue(applied, "sources", "WEBSITE").sources).toEqual([]);
    expect(applied.leadStatuses).toEqual(["NEW"]);
  });

  it("uses OR inside a category and AND across employee and programme", () => {
    const leads = [
      lead({ id: "a", assignedToUserId: COUNSELLOR_A, programmeId: PROGRAMME_A, source: "WEBSITE" }),
      lead({ id: "b", assignedToUserId: COUNSELLOR_B, programmeId: PROGRAMME_A, source: "PHONE" }),
      lead({ id: "c", assignedToUserId: COUNSELLOR_A, programmeId: PROGRAMME_B, source: "WEBSITE" }),
      lead({ id: "d", assignedToUserId: null, programmeId: PROGRAMME_A, source: "REFERRAL" }),
    ];
    const filters = parseCommandCenterFilters({
      counsellorId: `${COUNSELLOR_A},${COUNSELLOR_B}`,
      programmeId: PROGRAMME_A,
      source: "WEBSITE,PHONE",
    });
    const result = applyCommandCenterPopulation({
      leads,
      applications: [],
      filters,
      offerings: new Map(),
      vendorCodes: new Set(),
      createdRange: null,
    });
    expect(result.leads.map((row) => row.id).sort()).toEqual(["a", "b"]);
  });

  it("includes unassigned prospects together with a selected counsellor", () => {
    const result = applyCommandCenterPopulation({
      leads: [
        lead({ id: "assigned", assignedToUserId: COUNSELLOR_A }),
        lead({ id: "open", assignedToUserId: null }),
        lead({ id: "other", assignedToUserId: COUNSELLOR_B }),
      ],
      applications: [],
      filters: parseCommandCenterFilters({ counsellorId: COUNSELLOR_A, unassigned: "1" }),
      offerings: new Map(),
      vendorCodes: new Set(),
      createdRange: null,
    });
    expect(result.leads.map((row) => row.id).sort()).toEqual(["assigned", "open"]);
  });

  it("does not add lead rows into application totals", () => {
    const result = applyCommandCenterPopulation({
      leads: [lead({ id: "lead", convertedApplicationId: "app-1", status: "CONVERTED" })],
      applications: [
        application({ id: "app-1", currentRound: "ROUND_5_CONFIRMATION" }),
        application({ id: "app-2", programmeId: PROGRAMME_B, currentRound: "ROUND_1_MET" }),
      ],
      filters: parseCommandCenterFilters({
        leadStatus: "CONVERTED",
        stage: "ROUND_5_CONFIRMATION",
      }),
      offerings: new Map(),
      vendorCodes: new Set(),
      createdRange: null,
    });
    expect(result.leads.map((row) => row.id)).toEqual(["lead"]);
    expect(result.applications.map((row) => row.id)).toEqual(["app-1"]);
  });

  it("uses submission time for the application date window, falling back only for population filtering", () => {
    const result = applyCommandCenterPopulation({
      leads: [],
      applications: [
        application({
          id: "submitted-outside",
          createdAt: "2026-10-10T00:00:00.000Z",
          submittedAt: "2026-09-30T23:59:59.999Z",
        }),
        application({
          id: "unsubmitted-created-inside",
          createdAt: "2026-10-10T00:00:00.000Z",
          submittedAt: null,
        }),
      ],
      filters: parseCommandCenterFilters({ datePreset: "CUSTOM", from: "2026-10-01", to: "2026-10-31" }),
      offerings: new Map(),
      vendorCodes: new Set(),
      createdRange: {
        fromIso: "2026-10-01T00:00:00.000Z",
        toIso: "2026-10-31T23:59:59.999Z",
      },
    });
    expect(result.applications.map((row) => row.id)).toEqual(["unsubmitted-created-inside"]);
  });

  it("keeps business-event dates distinct from the application aging clock", () => {
    const unsubmitted = application({
      createdAt: "2026-10-02T00:00:00.000Z",
      submittedAt: null,
      confirmationStatus: "CONFIRMED",
      confirmedAt: null,
    });
    expect(applicationSubmissionEventAt(unsubmitted)).toBeNull();
    expect(applicationConfirmationEventAt(unsubmitted)).toBeNull();
    expect(applicationAgeClockAt(unsubmitted)).toBe(unsubmitted.createdAt);

    const confirmed = application({
      submittedAt: "2026-10-03T00:00:00.000Z",
      confirmationStatus: "CONFIRMED",
      confirmedAt: "2026-10-20T00:00:00.000Z",
    });
    expect(applicationSubmissionEventAt(confirmed)).toBe(confirmed.submittedAt);
    expect(applicationConfirmationEventAt(confirmed)).toBe(confirmed.confirmedAt);
    expect(applicationAgeClockAt(confirmed)).toBe(confirmed.submittedAt);
    expect(
      applicationConfirmationEventAt({ ...confirmed, confirmationStatus: "CANCELLED" }),
    ).toBeNull();
  });

  it("preserves filters on prospect drill-down links", () => {
    const filters = parseCommandCenterFilters({
      programmeId: PROGRAMME_A,
      source: "WEBSITE",
      unassigned: "1",
    });
    const href = withCommandCenterFilters("/admissions/leads", filters);
    expect(href).toContain("programmeId=" + PROGRAMME_A);
    expect(href).toContain("source=WEBSITE");
    expect(href).toContain("queue=UNASSIGNED");
    expect(href).toContain("createdPreset=ALL");
  });

  it("keeps portfolio and stock lead drills all-time; period stays on other lists", () => {
    const filters = parseCommandCenterFilters({});
    expect(filters.datePreset).toBe("LAST_7_DAYS");
    // Total / My leads KPIs are all-time — do not shrink to LAST_7_DAYS.
    expect(withCommandCenterFilters("/admissions/leads", filters)).toContain(
      "createdPreset=ALL",
    );
    expect(withCommandCenterFilters("/admissions/leads?queue=MY", filters)).toContain(
      "createdPreset=ALL",
    );
    expect(withCommandCenterFilters("/admissions/applications", filters)).toContain(
      "datePreset=LAST_7_DAYS",
    );
    expect(
      withCommandCenterFilters("/admissions/confirmed?status=CONFIRMED", filters),
    ).toContain("datePreset=LAST_7_DAYS");
    expect(withCommandCenterFilters("/admissions/leads?queue=OVERDUE", filters)).toContain(
      "createdPreset=ALL",
    );
    // Source / status filtered desk still inherits the dashboard period.
    expect(
      withCommandCenterFilters("/admissions/leads?source=WEBSITE&status=NEW", filters),
    ).toContain("createdPreset=LAST_7_DAYS");
  });
});

describe("command center confirmation display", () => {
  it("keeps R5 in the funnel and leaves the confirmed outcome on the overview", () => {
    const reachedConfirmation = snapshot({
      documentsState: "COMPLETE",
      eligibilityStatus: "ELIGIBLE",
      assessmentState: "completed",
      interviewState: "completed",
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
    });
    const confirmed = snapshot({
      ...reachedConfirmation,
      confirmationStatus: "CONFIRMED",
    });
    const snapshots = [
      ...Array.from({ length: 24 }, () => snapshot()),
      reachedConfirmation,
      confirmed,
      confirmed,
    ];
    expect(snapshots).toHaveLength(27);

    const counts = countBusinessFunnelFromSnapshots(snapshots);
    const stages = visibleCommandCenterFunnelStages(buildBusinessFunnelStages(counts));
    const overview = countBusinessOverviewFromSnapshots(snapshots);

    expect(counts.applications).toBe(27);
    expect(counts.ROUND_5_CONFIRMATION).toBe(3);
    expect(counts.CONFIRMED).toBe(2);
    expect(stages.map((stage) => stage.key)).not.toContain("CONFIRMED");
    expect(stages.at(-1)?.key).toBe("ROUND_5_CONFIRMATION");
    expect(stages.at(-1)?.count).toBe(3);
    expect(stages.at(-1)?.conversionFromPrevious).not.toBeNull();
    expect(overview.confirmed).toBe(2);
    expect(overview.applications).toBe(27);
    expect(overview.conversionPercent).toBe(Math.round((2 / 27) * 1000) / 10);
  });
});

describe("command center drill-down constraints", () => {
  it("keeps OR inside one field and does not collapse it with a single list equality", () => {
    const filters = parseCommandCenterFilters({
      programmeId: [PROGRAMME_A, PROGRAMME_B],
      counsellorId: [COUNSELLOR_A, COUNSELLOR_B],
      source: ["WEBSITE", "WALK_IN"],
      datePreset: "TODAY",
    });
    const suppressions = commandCenterListSuppressions(filters);
    expect(suppressions.leadProgramme).toBe(true);
    expect(suppressions.applicationProgramme).toBe(true);
    expect(suppressions.leadAssignee).toBe(true);
    expect(suppressions.leadSource).toBe(true);
    expect(suppressions.leadCreated).toBe(true);
    expect(suppressions.applicationStatus).toBe(false);
    const href = withCommandCenterFilters(
      `/admissions/leads?assignedToUserId=${COUNSELLOR_A}`,
      filters,
    );
    expect(href).toContain(`assignedToUserId=${COUNSELLOR_A}`);
    expect(href).toContain(`programmeId=${PROGRAMME_A}`);
    expect(href).toContain(`programmeId=${PROGRAMME_B}`);
  });

  it("returns no rows for an empty allowed id list and keeps rows when no drill-down is active", () => {
    const rows = [{ id: "a" }, { id: "b" }];
    expect(retainAllowedIds(rows, (row) => row.id, [])).toEqual([]);
    expect(retainAllowedIds(rows, (row) => row.id, null)).toEqual(rows);
    expect(retainAllowedIds(rows, (row) => row.id, ["b"])).toEqual([{ id: "b" }]);
  });

  it("lets only the latest Apply navigation win", () => {
    expect(isLatestNavigation(2, 2)).toBe(true);
    expect(isLatestNavigation(1, 2)).toBe(false);
  });
});

describe("command center access boundaries", () => {
  const admissionsAdmin = [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }];
  const placementsAdmin = [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }];

  it("allows Super Admin and Admissions Head, and refuses other roles", () => {
    expect(canViewAdmissionsReports(true)).toBe(true);
    expect(canViewAdmissionsReports(false)).toBe(false);
    expect(canManageAdmissionsTeam(["GLOBAL_SUPER_ADMIN"], true, [])).toBe(true);
    expect(canManageAdmissionsTeam(["MODULE_ADMIN"], true, admissionsAdmin)).toBe(true);
    expect(canManageAdmissionsTeam(["MODULE_ADMIN"], true, [])).toBe(false);
    expect(canManageAdmissionsTeam(["MODULE_ADMIN"], true, placementsAdmin)).toBe(false);
    expect(canManageAdmissionsTeam(["GLOBAL_SUPER_ADMIN"], false, [])).toBe(false);
    expect(canManageAdmissionsLeadOps(["FACULTY"], true, [], "ADMISSIONS_COUNSELLOR")).toBe(false);
    expect(canManageAdmissionsLeadOps(["FACULTY"], true, [], "ADMISSIONS_OFFICER")).toBe(false);
    expect(canManageAdmissionsLeadOps(["FACULTY"], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    expect(canManageAdmissionsLeadOps(["MODULE_ADMIN"], true, admissionsAdmin, "ADMISSIONS_OFFICER")).toBe(true);
    expect(canAssignAdmissionsCrmTask(false, COUNSELLOR_B, COUNSELLOR_A)).toBe(false);
    expect(canAssignAdmissionsCrmTask(false, COUNSELLOR_A, COUNSELLOR_A)).toBe(true);
    expect(canAssignAdmissionsCrmTask(true, COUNSELLOR_B, COUNSELLOR_A)).toBe(true);
  });

  it("keeps drill-down queries on the session institution and refuses an empty match set", () => {
    const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8");
    const between = (source: string, start: string, end: string) => {
      const from = source.indexOf(start);
      const to = source.indexOf(end, from + start.length);
      return source.slice(from, to === -1 ? undefined : to);
    };
    const population = read("src/server/services/admissions/command-center-population.ts");
    const leads = between(
      read("src/server/services/admissions/leads.ts"),
      "export async function listLeads",
      "export async function ",
    );
    const applications = between(
      read("src/server/services/admissions/applications.ts"),
      "export async function listApplications",
      "export async function ",
    );
    const confirmations = between(
      read("src/server/services/admissions/admission-confirmations.ts"),
      "export async function listAdmissionConfirmations",
      "export async function ",
    );
    const selector = between(
      population,
      "async function selectCommandCenterPopulation",
      "export type CommandCenterDrillDown",
    );
    for (const source of [selector, applications, confirmations]) {
      expect(source).toContain("institution_id");
      expect(source).toContain("createAuthenticatedServerClient");
      expect(source).not.toContain("createServiceRoleClient");
    }
    // Lead Desk may use service-role indexed heads for queue speed, but only after
    // requireAdmissionsUser + explicit institution and counsellor scope filters.
    expect(leads).toContain("institution_id");
    expect(leads).toContain('.eq("institution_id", institutionId)');
    expect(leads).toContain("assertNotVendorCrmReader");
    expect(leads).toContain("requireAdmissionsUser");
    expect(leads).toContain("createAuthenticatedServerClient");
    expect(leads).toContain("loadServiceLeadReadAccess");
    expect(leads).toContain("isCounsellorLeadScoped");
    expect(selector).toContain("ctx.session.user.institution_id");
    expect(selector).toContain("convertedApplicationIds");
    expect(selector).toContain("applicationIds: convertedApplicationIds");
    // Strict drill-down null-safety: empty/invalid match sets never expand to unrestricted leads.
    expect(leads).toContain("drillDownLeadIds.length === 0");
    // Queue counts gate service-role heads behind auth + explicit institution scope.
    const leadsSource = read("src/server/services/admissions/leads.ts");
    expect(leadsSource).toContain("isServiceRoleConfigured");
    expect(leadsSource).toContain("leadIds: drillDownLeadIds");
    expect(applications).toContain("drillDown.applicationIds.length === 0");
    expect(confirmations).toContain("applicationIds.length === 0");
    expect(population).toContain('eq("status", "COMPLETED")');
  });
});
