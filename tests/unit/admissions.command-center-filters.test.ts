import { describe, expect, it } from "vitest";
import {
  buildBusinessFunnelStages,
  countBusinessFunnelFromSnapshots,
  countBusinessOverviewFromSnapshots,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";
import {
  applyCommandCenterPopulation,
  commandCenterFilterCount,
  commandCenterFiltersHref,
  isCommandCenterFilterEmpty,
  parseCommandCenterFilters,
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
    expect(commandCenterFilterCount(filters)).toBe(6);
  });

  it("keeps an empty filter off the dashboard URL", () => {
    expect(commandCenterFiltersHref("/admissions/dashboard", parseCommandCenterFilters({}))).toBe(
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
