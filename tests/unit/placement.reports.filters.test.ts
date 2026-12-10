import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCompanyReportRows,
  buildDriveReportRows,
  buildStudentJourneyRows,
  type PlacementReportFacts,
} from "@/lib/placement/reports-aggregate";
import {
  civilDateRangeToInstants,
  isCivilDate,
  isReportDateRangeInverted,
  parsePlacementReportQuery,
} from "@/lib/placement/reports-query";
import { civilDateTimeToUtcIso } from "@/lib/placement/institution-datetime";
import {
  hasActivePlacementReportFilters,
  parsePlacementReportsPageQuery,
  placementCompanyDrivesHref,
  placementDriveStudentsHref,
  placementReportClearHref,
  placementReportServiceInput,
  placementReportsHref,
  placementReportSwitchHref,
  PLACEMENT_REPORT_DATE_RANGE_ERROR,
} from "@/lib/placement/reports-page-query";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const COMPANY_X = "11111111-1111-4111-8111-111111111111";
const COMPANY_Y = "22222222-2222-4222-8222-222222222222";
const COMPANY_FOREIGN = "12121212-1212-4212-8212-121212121212";
const DRIVE_1 = "33333333-3333-4333-8333-333333333333";
const DRIVE_2 = "44444444-4444-4444-8444-444444444444";
const DRIVE_3 = "55555555-5555-4555-8555-555555555555";
const DRIVE_FOREIGN = "56565656-5656-4656-8656-565656565656";
const STUDENT_A = "66666666-6666-4666-8666-666666666666";
const STUDENT_B = "77777777-7777-4777-8777-777777777777";
const OFFER_A1 = "aaaa1111-1111-4111-8111-111111111111";
const OFFER_A2 = "aaaa2222-2222-4222-8222-222222222222";
const OFFER_B1 = "aaaa3333-3333-4333-8333-333333333333";
const BASE = "/placements/reports";

function facts(): PlacementReportFacts {
  return {
    companies: [
      { id: COMPANY_X, company_name: "Acme Corp", status: "ACTIVE", institution_id: INST_A },
      { id: COMPANY_Y, company_name: "Beta Ltd", status: "INACTIVE", institution_id: INST_A },
    ],
    drives: [
      {
        id: DRIVE_1,
        institution_id: INST_A,
        company_id: COMPANY_X,
        drive_code: "D1",
        title: "Campus Hiring",
        job_role: "SDE",
        job_location: "Chennai",
        status: "IN_PROGRESS",
        drive_start_at: "2026-03-10T18:30:00Z",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-03-11T00:00:00Z",
      },
      {
        id: DRIVE_2,
        institution_id: INST_A,
        company_id: COMPANY_X,
        drive_code: "D2",
        title: "Analytics Drive",
        job_role: "Analyst",
        job_location: "Madurai",
        status: "OPEN",
        drive_start_at: null,
        created_at: "2026-04-01T00:00:00Z",
        updated_at: "2026-04-02T00:00:00Z",
      },
      {
        id: DRIVE_3,
        institution_id: INST_A,
        company_id: COMPANY_Y,
        drive_code: "D3",
        title: "Beta Pool",
        job_role: "Data Engineer",
        job_location: "Coimbatore",
        status: "DRAFT",
        drive_start_at: "2026-05-01T00:00:00Z",
        created_at: "2026-02-01T00:00:00Z",
        updated_at: "2026-05-02T00:00:00Z",
      },
    ],
    eligibilityGenerations: [],
    eligibilitySnapshots: [],
    registrations: [
      { drive_id: DRIVE_1, student_id: STUDENT_A, status: "REGISTERED" },
      { drive_id: DRIVE_1, student_id: STUDENT_B, status: "REGISTERED" },
      { drive_id: DRIVE_3, student_id: STUDENT_B, status: "REGISTERED" },
    ],
    attendance: [],
    finalSelectionHeaders: [],
    finalSelectionResults: [],
    offers: [
      {
        id: OFFER_A1,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_A,
        status: "ACCEPTED",
        published_at: "2026-03-20T00:00:00Z",
        offer_date: "2026-03-19",
        expected_joining_date: "2026-06-01",
      },
      {
        id: OFFER_A2,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_A,
        status: "DECLINED",
        published_at: "2026-03-21T00:00:00Z",
        offer_date: "2026-03-20",
        expected_joining_date: null,
      },
      {
        id: OFFER_B1,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_B,
        status: "PUBLISHED",
        published_at: "2026-03-22T00:00:00Z",
        offer_date: "2026-03-21",
        expected_joining_date: "2026-07-01",
      },
    ],
    joinings: [
      {
        id: "bbbb1111-1111-4111-8111-111111111111",
        offer_id: OFFER_A1,
        drive_id: DRIVE_1,
        company_id: COMPANY_X,
        student_id: STUDENT_A,
        status: "JOINED",
        actual_joining_date: "2026-06-02",
        finalized_at: "2026-06-02T10:00:00Z",
      },
    ],
    assessmentResults: [],
    selectionDecisions: [],
    students: [
      { id: STUDENT_A, full_name: "Alice Student", register_number: "REG001", institution_id: INST_A },
      { id: STUDENT_B, full_name: "Bob Student", register_number: "REG002", institution_id: INST_A },
    ],
  };
}

function filters(input: Record<string, unknown>) {
  const parsed = parsePlacementReportQuery(input);
  return { ...parsed, ...civilDateRangeToInstants(parsed, null) };
}

describe("report page query parsing", () => {
  it("keeps only filters meaningful for the selected report", () => {
    const companies = parsePlacementReportsPageQuery({
      report: "companies",
      search: "  Acme  ",
      companyStatus: "active",
      joiningStatus: "JOINED",
      driveStatus: "OPEN",
      companyId: COMPANY_X,
      dateFrom: "2026-03-01",
    });
    expect(companies.search).toBe("Acme");
    expect(companies.companyStatus).toBe("ACTIVE");
    expect(companies.joiningStatus).toBe("ALL");
    expect(companies.driveStatus).toBe("ALL");
    expect(companies.companyId).toBeNull();
    expect(companies.dateFrom).toBe("2026-03-01");

    const students = parsePlacementReportsPageQuery({
      report: "students",
      driveStatus: "OPEN",
      dateFrom: "2026-03-01",
      offerStatus: "PUBLISHED",
      joiningStatus: "NOT_JOINED",
      driveId: DRIVE_1,
    });
    expect(students.driveStatus).toBe("ALL");
    expect(students.dateFrom).toBe("2026-03-01");
    expect(students.period).toBe("custom");
    expect(students.offerStatus).toBe("PUBLISHED");
    expect(students.joiningStatus).toBe("NOT_JOINED");
    expect(students.driveId).toBe(DRIVE_1);
  });

  it("sanitizes invalid enums, UUIDs, dates, arrays, and long search terms", () => {
    const query = parsePlacementReportsPageQuery({
      report: ["drives", "students"],
      driveStatus: "NOPE",
      companyId: "not-a-uuid",
      dateFrom: "2026-02-30",
      dateTo: "2026/03/01",
      search: "x".repeat(250),
      page: "-3",
      pageSize: "9999",
    });
    expect(query.report).toBe("drives");
    expect(query.driveStatus).toBe("ALL");
    expect(query.companyId).toBeNull();
    expect(query.dateFrom).toBeNull();
    expect(query.dateTo).toBeNull();
    expect(query.search).toHaveLength(100);
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(200);
  });

  it("ignores client-supplied institutionId entirely", () => {
    const query = parsePlacementReportsPageQuery({ report: "drives", institutionId: INST_B });
    expect(query).not.toHaveProperty("institutionId");
    expect(placementReportServiceInput(query)).not.toHaveProperty("institutionId");
    expect(
      placementReportsHref({
        basePath: BASE,
        report: "drives",
        filters: { institutionId: INST_B } as never,
      }),
    ).not.toContain("institutionId");
  });

  it("surfaces dateFrom > dateTo without swapping", () => {
    const query = parsePlacementReportsPageQuery({
      report: "drives",
      dateFrom: "2026-05-10",
      dateTo: "2026-05-01",
    });
    expect(query.dateError).toBe(PLACEMENT_REPORT_DATE_RANGE_ERROR);
    expect(query.dateFrom).toBe("2026-05-10");
    expect(query.dateTo).toBe("2026-05-01");
    expect(
      parsePlacementReportsPageQuery({ report: "drives", dateFrom: "2026-05-01", dateTo: "2026-05-01" })
        .dateError,
    ).toBeNull();
  });

  it("builds service input from active, report-relevant filters only", () => {
    const query = parsePlacementReportsPageQuery({
      report: "students",
      page: "3",
      companyId: COMPANY_X,
      offerStatus: "ALL",
      search: "",
    });
    expect(placementReportServiceInput(query)).toEqual({ page: 3, pageSize: 25, companyId: COMPANY_X });
    expect(hasActivePlacementReportFilters("students", query)).toBe(true);
    expect(hasActivePlacementReportFilters("students", parsePlacementReportsPageQuery({ report: "students" }))).toBe(false);
  });
});

describe("report URL state", () => {
  const drivesQuery = parsePlacementReportsPageQuery({
    report: "drives",
    search: "sde",
    companyId: COMPANY_X,
    driveStatus: "OPEN",
    dateFrom: "2026-03-01",
    dateTo: "2026-03-31",
    page: "4",
  });

  it("omits empty filters and resets to page 1 on filter submission", () => {
    expect(
      placementReportsHref({
        basePath: BASE,
        report: "companies",
        page: 1,
        filters: { search: "", companyStatus: "ALL", dateFrom: null },
      }),
    ).toBe("/placements/reports?report=companies&page=1&pageSize=25");
  });

  it("pagination preserves filters", () => {
    const href = placementReportsHref({ basePath: BASE, report: "drives", page: 5, filters: drivesQuery });
    expect(href).toBe(
      `/placements/reports?report=drives&search=sde&companyId=${COMPANY_X}&driveStatus=OPEN&dateFrom=2026-03-01&dateTo=2026-03-31&page=5&pageSize=25`,
    );
  });

  it("clear filters keeps the report and resets page", () => {
    expect(placementReportClearHref({ basePath: BASE, report: "drives", pageSize: 20 })).toBe(
      "/placements/reports?report=drives&page=1&pageSize=20",
    );
  });

  it("report switching carries only shared, meaningful filters", () => {
    const toCompanies = placementReportSwitchHref({
      from: "drives",
      to: "companies",
      filters: drivesQuery,
      pageSize: 20,
      basePath: BASE,
    });
    expect(toCompanies).toBe(
      "/placements/reports?report=companies&dateFrom=2026-03-01&dateTo=2026-03-31&page=1&pageSize=20",
    );

    const toStudents = placementReportSwitchHref({
      from: "drives",
      to: "students",
      filters: drivesQuery,
      pageSize: 20,
      basePath: BASE,
    });
    expect(toStudents).toBe(
      `/placements/reports?report=students&companyId=${COMPANY_X}&dateFrom=2026-03-01&dateTo=2026-03-31&page=1&pageSize=20`,
    );
    expect(toStudents).not.toContain("driveStatus");
    expect(toStudents).not.toContain("search");

    const studentsQuery = parsePlacementReportsPageQuery({
      report: "students",
      joiningStatus: "JOINED",
      offerStatus: "ACCEPTED",
      companyId: COMPANY_X,
    });
    const studentsToCompanies = placementReportSwitchHref({
      from: "students",
      to: "companies",
      filters: studentsQuery,
      pageSize: 20,
      basePath: BASE,
    });
    expect(studentsToCompanies).toBe("/placements/reports?report=companies&page=1&pageSize=20");
  });

  it("builds company → drives and drive → students drill-down links", () => {
    expect(placementCompanyDrivesHref({ basePath: BASE, companyId: COMPANY_X })).toBe(
      `/placements/reports?report=drives&companyId=${COMPANY_X}&page=1&pageSize=25`,
    );
    expect(
      placementCompanyDrivesHref({
        basePath: BASE,
        companyId: COMPANY_X,
        dateFrom: "2026-03-01",
        dateTo: "2026-03-31",
      }),
    ).toBe(
      `/placements/reports?report=drives&companyId=${COMPANY_X}&dateFrom=2026-03-01&dateTo=2026-03-31&page=1&pageSize=25`,
    );
    expect(placementDriveStudentsHref({ basePath: BASE, driveId: DRIVE_1, companyId: COMPANY_X })).toBe(
      `/placements/reports?report=students&companyId=${COMPANY_X}&driveId=${DRIVE_1}&page=1&pageSize=25`,
    );
  });
});

describe("report date bounds", () => {
  it("validates strict civil dates", () => {
    expect(isCivilDate("2026-02-28")).toBe(true);
    expect(isCivilDate("2028-02-29")).toBe(true);
    expect(isCivilDate("2026-02-29")).toBe(false);
    expect(isCivilDate("2026-3-1")).toBe(false);
    expect(isCivilDate("2026-03-01T00:00")).toBe(false);
  });

  it("expands civil days to inclusive institution-local bounds", () => {
    const toUtc = (civil: string) => civilDateTimeToUtcIso(civil, "Asia/Kolkata");
    expect(civilDateRangeToInstants({ dateFrom: "2026-03-10", dateTo: "2026-03-10" }, toUtc)).toEqual({
      dateFrom: "2026-03-09T18:30:00.000Z",
      dateTo: "2026-03-10T18:29:59.999Z",
    });
    expect(civilDateRangeToInstants({ dateFrom: "2026-03-10", dateTo: "2026-03-10" }, null)).toEqual({
      dateFrom: "2026-03-10T00:00:00.000Z",
      dateTo: "2026-03-10T23:59:59.999Z",
    });
    expect(isReportDateRangeInverted("2026-03-11", "2026-03-10")).toBe(true);
    expect(isReportDateRangeInverted("2026-03-10", "2026-03-10")).toBe(false);
  });
});

describe("company report filters", () => {
  it("filters by company name search and company status", () => {
    expect(buildCompanyReportRows(facts(), filters({ search: "acme" })).map((r) => r.company_id)).toEqual([
      COMPANY_X,
    ]);
    expect(
      buildCompanyReportRows(facts(), filters({ companyStatus: "INACTIVE" })).map((r) => r.company_id),
    ).toEqual([COMPANY_Y]);
  });

  it("drive date range restricts companies to drives in range, dateTo inclusive", () => {
    const rows = buildCompanyReportRows(facts(), filters({ dateFrom: "2026-03-10", dateTo: "2026-03-10" }));
    expect(rows.map((r) => r.company_id)).toEqual([COMPANY_X]);
    expect(rows[0]!.drive_count).toBe(1);
  });
});

describe("drive report filters", () => {
  it("searches drive title, company name, and job role", () => {
    expect(buildDriveReportRows(facts(), filters({ search: "analyst" })).map((r) => r.drive_id)).toEqual([DRIVE_2]);
    expect(buildDriveReportRows(facts(), filters({ search: "beta" })).map((r) => r.drive_id)).toEqual([DRIVE_3]);
    expect(buildDriveReportRows(facts(), filters({ search: "campus" })).map((r) => r.drive_id)).toEqual([DRIVE_1]);
  });

  it("filters by company, drive status, and date with created_at fallback", () => {
    expect(buildDriveReportRows(facts(), filters({ companyId: COMPANY_Y })).map((r) => r.drive_id)).toEqual([
      DRIVE_3,
    ]);
    expect(buildDriveReportRows(facts(), filters({ driveStatus: "OPEN" })).map((r) => r.drive_id)).toEqual([
      DRIVE_2,
    ]);
    expect(
      buildDriveReportRows(facts(), filters({ dateFrom: "2026-04-01", dateTo: "2026-04-30" })).map(
        (r) => r.drive_id,
      ),
    ).toEqual([DRIVE_2]);
  });

  it("returns nothing for a foreign company id", () => {
    expect(buildDriveReportRows(facts(), filters({ companyId: COMPANY_FOREIGN }))).toEqual([]);
  });
});

describe("student journey filters", () => {
  it("searches full name and register number", () => {
    expect(
      buildStudentJourneyRows(facts(), filters({ search: "reg002" })).map((r) => `${r.student_id}:${r.drive_id}`),
    ).toEqual([`${STUDENT_B}:${DRIVE_1}`, `${STUDENT_B}:${DRIVE_3}`]);
    expect(buildStudentJourneyRows(facts(), filters({ search: "alice" })).map((r) => r.student_id)).toEqual([
      STUDENT_A,
    ]);
  });

  it("offer status matches if any offer matches and keeps every offer visible", () => {
    const declined = buildStudentJourneyRows(facts(), filters({ offerStatus: "DECLINED" }));
    expect(declined).toHaveLength(1);
    expect(declined[0]!.student_id).toBe(STUDENT_A);
    expect(declined[0]!.offer_count).toBe(2);
    expect(declined[0]!.offers.map((o) => o.status).sort()).toEqual(["ACCEPTED", "DECLINED"]);
  });

  it("PUBLISHED means current offer status, not offers issued", () => {
    const published = buildStudentJourneyRows(facts(), filters({ offerStatus: "PUBLISHED" }));
    expect(published.map((r) => r.student_id)).toEqual([STUDENT_B]);
  });

  it("filters by joining status and by company + drive", () => {
    expect(
      buildStudentJourneyRows(facts(), filters({ joiningStatus: "JOINED" })).map((r) => r.student_id),
    ).toEqual([STUDENT_A]);
    expect(buildStudentJourneyRows(facts(), filters({ joiningStatus: "NOT_JOINED" }))).toEqual([]);
    expect(
      buildStudentJourneyRows(facts(), filters({ companyId: COMPANY_Y, driveId: DRIVE_3 })).map(
        (r) => `${r.student_id}:${r.drive_id}`,
      ),
    ).toEqual([`${STUDENT_B}:${DRIVE_3}`]);
  });
});

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  calls: [] as { table: string; eq: [string, unknown][] }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/server/authz/modules", () => ({
  requirePlacementOperator: async () => ({
    user: { institution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
    roles: ["MODULE_ADMIN"],
    moduleRoles: [],
  }),
}));
vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: async () => "Asia/Kolkata",
}));
vi.mock("@/server/services/placement/campus-scope", () => ({
  resolvePlacementSelectedCampusContext: async () => ({
    campusId: "campus-alu",
    campusCode: "ALU",
  }),
  loadCampusScopedIdentityIds: async () => new Set<string>(),
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    from(table: string) {
      const eq: [string, unknown][] = [];
      const inFilters: [string, unknown[]][] = [];
      db.calls.push({ table, eq });
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          eq.push([column, value]);
          return builder;
        },
        in: (column: string, values: unknown[]) => {
          inFilters.push([column, values]);
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        then(resolve: (value: { data: Row[]; error: null }) => unknown) {
          const rows = (db.tables[table] ?? []).filter(
            (row) =>
              eq.every(([column, value]) => row[column] === value) &&
              inFilters.every(([column, values]) => values.includes(row[column])),
          );
          return Promise.resolve(resolve({ data: rows, error: null }));
        },
      };
      return builder;
    },
  }),
}));

describe("report service filters (institution-scoped)", () => {
  beforeEach(() => {
    db.calls.length = 0;
    db.tables = {
      placement_companies: [
        { id: COMPANY_X, company_name: "Acme Corp", status: "ACTIVE", institution_id: INST_A },
        { id: COMPANY_FOREIGN, company_name: "Foreign Co", status: "ACTIVE", institution_id: INST_B },
      ],
      placement_drives: [
        {
          id: DRIVE_1,
          institution_id: INST_A,
          company_id: COMPANY_X,
          drive_code: "D1",
          title: "Evening IST",
          job_role: "SDE",
          job_location: "Chennai",
          status: "OPEN",
          drive_start_at: "2026-03-10T10:00:00Z",
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
        {
          id: DRIVE_2,
          institution_id: INST_A,
          company_id: COMPANY_X,
          drive_code: "D2",
          title: "Next IST day",
          job_role: "SDE",
          job_location: "Chennai",
          status: "OPEN",
          drive_start_at: "2026-03-10T20:00:00Z",
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
        {
          id: DRIVE_FOREIGN,
          institution_id: INST_B,
          company_id: COMPANY_FOREIGN,
          drive_code: "F1",
          title: "Foreign Drive",
          job_role: "SDE",
          job_location: "Elsewhere",
          status: "OPEN",
          drive_start_at: "2026-03-10T10:00:00Z",
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ],
    };
  });

  it("filter options come only from the session institution", async () => {
    const { listPlacementReportFilterOptions } = await import("@/server/services/placement/reports");
    const options = await listPlacementReportFilterOptions();
    expect(options.companies.map((c) => c.id)).toEqual([COMPANY_X]);
    expect(options.drives.map((d) => d.id).sort()).toEqual([DRIVE_1, DRIVE_2].sort());
    for (const call of db.calls) {
      expect(call.eq).toContainEqual(["institution_id", INST_A]);
    }
  });

  it("drive dates are whole days in the institution timezone", async () => {
    const { listPlacementDriveReport } = await import("@/server/services/placement/reports");
    const result = await listPlacementDriveReport({ dateFrom: "2026-03-10", dateTo: "2026-03-10" });
    expect(result.items.map((r) => r.drive_id)).toEqual([DRIVE_1]);
  });

  it("a foreign company or drive id yields no rows", async () => {
    const { listPlacementDriveReport, listPlacementStudentJourneyReport } = await import(
      "@/server/services/placement/reports"
    );
    expect((await listPlacementDriveReport({ companyId: COMPANY_FOREIGN })).total).toBe(0);
    expect((await listPlacementStudentJourneyReport({ driveId: DRIVE_FOREIGN })).total).toBe(0);
  });

  it("rejects an inverted date range and client institution scope", async () => {
    const { listPlacementDriveReport } = await import("@/server/services/placement/reports");
    await expect(
      listPlacementDriveReport({ dateFrom: "2026-03-11", dateTo: "2026-03-10" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(listPlacementDriveReport({ institutionId: INST_B })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
