import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  chunkIds,
  mergeRowsById,
  buildApplicationSearchOrClause,
  APPLICATION_SEARCH_APPLICANT_BATCH,
  APPLICATION_SEARCH_ID_CHUNK,
  APPLICATION_SEARCH_IN_OR_LIMIT,
} from "@/lib/admissions/application-search";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import {
  appendScopeToHref,
  applicationsHrefForBusinessRound,
  computeSeatCapacityHealth,
  countBusinessFunnelFromSnapshots,
  countBusinessOverviewFromSnapshots,
  countBusinessQueueFromSnapshots,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";
import { admissionsApplicationsListQuerySchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const UNIVERSITY = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const FOREIGN = "33333333-3333-4333-8333-333333333333";
const INSTITUTION = "inst-a";
const OTHER_INSTITUTION = "inst-b";

function snap(overrides: Partial<BusinessJourneySnapshot> = {}): BusinessJourneySnapshot {
  return {
    applicationStatus: "SUBMITTED",
    documentsState: "COMPLETE",
    eligibilityStatus: "ELIGIBLE",
    assessmentState: "completed",
    interviewState: "completed",
    counsellorDiscussionStatus: "COMPLETED",
    selectionDecision: "SELECTED",
    feeDiscussionStatus: "COMPLETED",
    offerStatus: "ACCEPTED",
    confirmationStatus: "CONFIRMED",
    handoverStatus: null,
    ...overrides,
  };
}

type StoredApplication = {
  id: string;
  institution_id: string;
  awarding_university_id: string | null;
  programme_id: string;
  intake_id: string;
  offering_id: string;
  status: string;
  application_number: string;
  applicant_name: string;
  created_at: string;
  business_round_id: string;
};

function buildApplications(total: number): StoredApplication[] {
  return Array.from({ length: total }, (_, index) => ({
    id: `id-${String(index).padStart(5, "0")}`,
    institution_id: index === 7 ? OTHER_INSTITUTION : INSTITUTION,
    awarding_university_id:
      index % 5 === 0 ? null : index % 2 === 0 ? UNIVERSITY : OTHER,
    programme_id: index % 3 === 0 ? "prog-a" : "prog-b",
    intake_id: index % 4 === 0 ? "intake-a" : "intake-b",
    offering_id: index % 6 === 0 ? "offer-a" : "offer-b",
    status: index % 8 === 0 ? "DRAFT" : "SUBMITTED",
    application_number: `APP-${index}`,
    applicant_name: index === total - 1 ? "late-page-student" : `Student ${index}`,
    created_at: new Date(Date.UTC(2026, 0, 1) + (total - index) * 1000).toISOString(),
    business_round_id: index % 2 === 0 ? "ROUND_3_COUNSELLING" : "ROUND_1_MET",
  }));
}

function matchesListFilters(
  row: StoredApplication,
  filters: {
    institutionId: string;
    awardingUniversityId?: string;
    programmeId?: string;
    intakeId?: string;
    offeringId?: string;
    status?: string;
    search?: string;
    businessRound?: string;
  },
) {
  if (row.institution_id !== filters.institutionId) return false;
  if (filters.awardingUniversityId === "NONE" && row.awarding_university_id != null) return false;
  if (
    filters.awardingUniversityId &&
    filters.awardingUniversityId !== "NONE" &&
    row.awarding_university_id !== filters.awardingUniversityId
  ) {
    return false;
  }
  if (filters.programmeId && row.programme_id !== filters.programmeId) return false;
  if (filters.intakeId && row.intake_id !== filters.intakeId) return false;
  if (filters.offeringId && row.offering_id !== filters.offeringId) return false;
  if (filters.status && filters.status !== "ALL" && row.status !== filters.status) return false;
  if (filters.businessRound && filters.businessRound !== "ALL" && row.business_round_id !== filters.businessRound) {
    return false;
  }
  if (filters.search) {
    const term = filters.search.toLowerCase();
    const hit =
      row.application_number.toLowerCase().includes(term) ||
      row.applicant_name.toLowerCase().includes(term);
    if (!hit) return false;
  }
  return true;
}

function createCappedStore(rows: StoredApplication[], apiCap = 1000) {
  const ordered = [...rows].sort(
    (left, right) =>
      right.created_at.localeCompare(left.created_at) || (left.id < right.id ? 1 : -1),
  );
  let calls = 0;
  let failOnCall: number | null = null;
  return {
    get calls() {
      return calls;
    },
    failOnCall(call: number) {
      failOnCall = call;
    },
    async fetchPage(
      from: number,
      to: number,
      filters: Parameters<typeof matchesListFilters>[1],
    ) {
      calls += 1;
      if (failOnCall != null && calls === failOnCall) {
        return { rows: [], error: { message: "page failed" } };
      }
      const scoped = ordered.filter((row) => matchesListFilters(row, filters));
      const span = to - from + 1;
      const slice =
        span > apiCap ? scoped.slice(from, from + apiCap) : scoped.slice(from, to + 1);
      return { rows: slice };
    },
  };
}

describe("applications university query", () => {
  it("keeps NONE and UUIDs, and treats blank or malformed values as all universities", () => {
    expect(
      admissionsApplicationsListQuerySchema.parse({ awardingUniversityId: "NONE" })
        .awardingUniversityId,
    ).toBe("NONE");
    expect(
      admissionsApplicationsListQuerySchema.parse({ awardingUniversityId: ` ${UNIVERSITY} ` })
        .awardingUniversityId,
    ).toBe(UNIVERSITY);
    expect(
      admissionsApplicationsListQuerySchema.parse({ awardingUniversityId: FOREIGN }).awardingUniversityId,
    ).toBe(FOREIGN);
    expect(
      admissionsApplicationsListQuerySchema.parse({ awardingUniversityId: "" }).awardingUniversityId,
    ).toBe("");
    expect(
      admissionsApplicationsListQuerySchema.parse({ awardingUniversityId: "not-a-uuid" })
        .awardingUniversityId,
    ).toBe("");
    expect(
      admissionsApplicationsListQuerySchema.parse({}).awardingUniversityId,
    ).toBe("");
  });

  it("rejects unknown query keys", () => {
    expect(() =>
      admissionsApplicationsListQuerySchema.parse({ awardingUniversityId: UNIVERSITY, extra: "no" }),
    ).toThrow();
  });
});

describe("applications university retrieval", () => {
  const listSource = read("src/server/services/admissions/applications.ts");
  const analyticsSource = read("src/server/services/admissions/business-journey-analytics.ts");
  const pageSource = read("src/app/(protected)/admissions/applications/page.tsx");
  const workspaceSource = read("src/components/admissions/applications-workspace.tsx");
  const dashboardSource = read("src/app/(protected)/admissions/dashboard/page.tsx");
  const reportsSource = read("src/app/(protected)/admissions/reports/page.tsx");

  it("filters null and exact university ids inside the institution and pages past the API cap", () => {
    expect(listSource).toContain('.is("awarding_university_id", null)');
    expect(listSource).toContain('.eq("awarding_university_id", query.awardingUniversityId)');
    expect(listSource).toContain('.eq("institution_id", institutionId)');
    expect(listSource).toContain("collectBoundedPages");
    expect(listSource).not.toContain(".limit(50)");
    expect(listSource).toContain("APPLICATION_SEARCH_ID_CHUNK");
    expect(listSource).not.toContain("createServiceRoleClient");
    expect(analyticsSource).toContain('.is("awarding_university_id", null)');
    expect(analyticsSource).toContain('.eq("awarding_university_id", scope.awardingUniversityId)');
    expect(analyticsSource).toContain("scopeWithoutUniversity");
    expect(analyticsSource).toContain("collectBoundedPages");
    const seatHealth = analyticsSource.slice(
      analyticsSource.indexOf("async function loadSeatHealthForScope"),
      analyticsSource.indexOf("export async function getBusinessJourneyDashboardAnalytics"),
    );
    expect(seatHealth).toContain("seat_capacity");
    expect(seatHealth).not.toContain("awarding_university_id");
    expect(pageSource).toContain("awardingUniversityId: query.awardingUniversityId || undefined");
    expect(workspaceSource).toContain("University Not Set");
    expect(workspaceSource).toContain("Offering-wide");
    expect(dashboardSource).not.toContain("awardingUniversityId");
    expect(reportsSource).not.toContain("awardingUniversityId");
  });

  it.each([0, 1, 499, 500, 999, 1000, 1001, 2500])(
    "retrieves every in-institution university match for total=%i under a 1000-row cap",
    async (total) => {
      const rows = buildApplications(total);
      const filters = { institutionId: INSTITUTION, awardingUniversityId: UNIVERSITY };
      const expected = rows.filter((row) => matchesListFilters(row, filters));
      const store = createCappedStore(rows);
      const retrieved = await collectBoundedPages(
        (from, to) => store.fetchPage(from, to, filters),
        { pageSize: 500, expectedTotal: expected.length },
      );
      expect(retrieved).toHaveLength(expected.length);
      expect(new Set(retrieved.map((row) => row.id)).size).toBe(expected.length);
      expect(retrieved.every((row) => row.awarding_university_id === UNIVERSITY)).toBe(true);
      expect(retrieved.every((row) => row.institution_id === INSTITUTION)).toBe(true);
      expect(store.calls).toBe(Math.floor(expected.length / 500) + 1);
    },
  );

  it("returns no rows for an unknown university and only null ids for NONE", async () => {
    const rows = buildApplications(30);
    const unknown = await collectBoundedPages(
      (from, to) =>
        createCappedStore(rows).fetchPage(from, to, {
          institutionId: INSTITUTION,
          awardingUniversityId: FOREIGN,
        }),
      { pageSize: 500, expectedTotal: 0 },
    );
    expect(unknown).toEqual([]);
    const unset = rows.filter((row) =>
      matchesListFilters(row, { institutionId: INSTITUTION, awardingUniversityId: "NONE" }),
    );
    const retrieved = await collectBoundedPages(
      (from, to) =>
        createCappedStore(rows).fetchPage(from, to, {
          institutionId: INSTITUTION,
          awardingUniversityId: "NONE",
        }),
      { pageSize: 500, expectedTotal: unset.length },
    );
    expect(retrieved).toHaveLength(unset.length);
    expect(retrieved.every((row) => row.awarding_university_id == null)).toBe(true);
  });

  it("keeps university scope when programme, intake, offering, status, search, or journey filters are added", () => {
    const rows = buildApplications(80);
    const combos = [
      { programmeId: "prog-a" },
      { intakeId: "intake-a" },
      { offeringId: "offer-a" },
      { status: "SUBMITTED" },
      { search: "late-page-student" },
      { businessRound: "ROUND_3_COUNSELLING" },
    ];
    for (const extra of combos) {
      const matched = rows.filter((row) =>
        matchesListFilters(row, {
          institutionId: INSTITUTION,
          awardingUniversityId: UNIVERSITY,
          ...extra,
        }),
      );
      expect(matched.every((row) => row.awarding_university_id === UNIVERSITY)).toBe(true);
      expect(matched.every((row) => row.institution_id === INSTITUTION)).toBe(true);
    }
    const late = rows.filter((row) =>
      matchesListFilters(row, {
        institutionId: INSTITUTION,
        awardingUniversityId: rows.at(-1)?.awarding_university_id ?? UNIVERSITY,
        search: "late-page-student",
      }),
    );
    expect(late.map((row) => row.applicant_name)).toEqual(["late-page-student"]);
  });

  it("fails the whole retrieval when a later page errors", async () => {
    const rows = buildApplications(2500);
    const filters = { institutionId: INSTITUTION, awardingUniversityId: UNIVERSITY };
    const expected = rows.filter((row) => matchesListFilters(row, filters));
    const store = createCappedStore(rows);
    store.failOnCall(2);
    await expect(
      collectBoundedPages((from, to) => store.fetchPage(from, to, filters), {
        pageSize: 500,
        expectedTotal: expected.length,
      }),
    ).rejects.toBeInstanceOf(BoundedPageFetchError);
  });

  it("pages applicant search past the old 50-id cap and dedupes application matches", () => {
    const applicants = Array.from({ length: 201 }, (_, index) => ({
      id: `applicant-${String(index).padStart(4, "0")}`,
    }));
    expect(applicants.length).toBeGreaterThan(50);
    const chunks = chunkIds(
      applicants.map((row) => row.id),
      APPLICATION_SEARCH_ID_CHUNK,
    );
    expect(chunks[0]).toHaveLength(APPLICATION_SEARCH_ID_CHUNK);
    expect(chunks.flat()).toHaveLength(201);
    expect(APPLICATION_SEARCH_APPLICANT_BATCH).toBeGreaterThan(50);
    expect(APPLICATION_SEARCH_IN_OR_LIMIT).toBeGreaterThan(APPLICATION_SEARCH_ID_CHUNK);
    const merged = mergeRowsById([
      { id: "id-00002", created_at: "2026-01-03T00:00:00.000Z" },
      { id: "id-00001", created_at: "2026-01-03T00:00:00.000Z" },
      { id: "id-00002", created_at: "2026-01-03T00:00:00.000Z" },
      { id: "id-00000", created_at: "2026-01-01T00:00:00.000Z" },
    ]);
    expect(merged.map((row) => row.id)).toEqual(["id-00002", "id-00001", "id-00000"]);
  });

  it("builds a single PostgREST or-clause for application-number and applicant ids", () => {
    expect(buildApplicationSearchOrClause(null, [])).toBeNull();
    expect(buildApplicationSearchOrClause('application_number.ilike."%abc%"', [])).toBe(
      'application_number.ilike."%abc%"',
    );
    expect(buildApplicationSearchOrClause(null, ["a", "b"])).toBe("applicant_id.in.(a,b)");
    expect(
      buildApplicationSearchOrClause('application_number.ilike."%abc%"', ["a", "b"]),
    ).toBe('application_number.ilike."%abc%",applicant_id.in.(a,b)');
    expect(listSource).toContain("fetchSearchPage");
    expect(listSource).toContain("APPLICATION_LIST_STUB_SELECT");
    expect(listSource).toContain("hydrateApplicationsByIds");
  });
});

describe("applications university-scoped operations", () => {
  it("changes overview, funnel, and queue with the university population and leaves seat capacity offering-wide", () => {
    const confirmed = snap();
    const selectedOnly = snap({
      confirmationStatus: null,
      offerStatus: null,
      feeDiscussionStatus: null,
      handoverStatus: null,
    });
    const acceptedOffer = snap({
      confirmationStatus: null,
      handoverStatus: null,
    });
    const otherUniversityConfirmed = snap();
    const universityRows = [
      { universityId: UNIVERSITY, snap: confirmed },
      { universityId: null, snap: selectedOnly },
      { universityId: OTHER, snap: acceptedOffer },
      { universityId: OTHER, snap: otherUniversityConfirmed },
    ];
    const all = countBusinessOverviewFromSnapshots(universityRows.map((row) => row.snap));
    const scoped = countBusinessOverviewFromSnapshots(
      universityRows.filter((row) => row.universityId === UNIVERSITY).map((row) => row.snap),
    );
    const unset = countBusinessOverviewFromSnapshots(
      universityRows.filter((row) => row.universityId == null).map((row) => row.snap),
    );
    expect(scoped.applications).toBe(1);
    expect(scoped.confirmed).toBe(1);
    expect(unset.confirmed).toBe(0);
    expect(all.confirmed).toBeGreaterThanOrEqual(scoped.confirmed);
    expect(
      countBusinessOverviewFromSnapshots([selectedOnly, acceptedOffer]).confirmed,
    ).toBe(0);

    const scopedFunnel = countBusinessFunnelFromSnapshots([confirmed]);
    const allFunnel = countBusinessFunnelFromSnapshots(universityRows.map((row) => row.snap));
    expect(scopedFunnel.applications).toBe(1);
    expect(allFunnel.applications).toBe(4);
    const scopedQueue = countBusinessQueueFromSnapshots([confirmed]);
    const allQueue = countBusinessQueueFromSnapshots(universityRows.map((row) => row.snap));
    const unsetQueue = countBusinessQueueFromSnapshots([selectedOnly]);
    expect(scopedQueue).not.toEqual(allQueue);
    expect(unsetQueue).not.toEqual(scopedQueue);

    const offeringConfirmed = all.confirmed;
    const health = computeSeatCapacityHealth({
      capacities: [25],
      confirmed: offeringConfirmed,
    });
    expect(health.seatCapacity).toBe(25);
    expect(health.confirmed).toBe(offeringConfirmed);
    expect(health.remaining).toBe(25 - offeringConfirmed);
    expect(health.confirmed).not.toBe(scoped.confirmed);
  });

  it("keeps university on applications drill-down links only when the scope includes it", () => {
    const href = applicationsHrefForBusinessRound("ROUND_3_COUNSELLING", {
      programmeId: "prog-a",
      awardingUniversityId: "NONE",
    });
    expect(href).toContain("awardingUniversityId=NONE");
    expect(href).toContain("programmeId=prog-a");
    expect(appendScopeToHref("/admissions/applications", { cycleId: "cycle-1" })).not.toContain(
      "awardingUniversityId",
    );
  });
});
