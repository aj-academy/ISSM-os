import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildStudentJourneyRows,
  type PlacementReportFacts,
} from "@/lib/placement/reports-aggregate";
import { formatPlacementStudentJourneyReportCsv } from "@/lib/placement/reports-export";
import { parsePlacementReportQuery } from "@/lib/placement/reports-query";
import { canViewPlacementReports } from "@/server/authz/placement";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const COMPANY = "11111111-1111-4111-8111-111111111111";
const DRIVE = "77d8da2c-bb9a-4b00-8419-799239f2c130";
const STUDENT = "95acde16-f0d8-4b46-b2d5-118ffefb69a3";
const OFFER = "cc2ac951-c74d-4b32-add9-d508bf0ebbb4";
const JOINING = "7f6f5bd7-a203-4e5f-84ab-89cc76dad0b1";

function facts(overrides: Partial<PlacementReportFacts> = {}): PlacementReportFacts {
  return {
    companies: [{ id: COMPANY, company_name: "DEMO Nova Systems", status: "ACTIVE", institution_id: INST_A }],
    drives: [
      {
        id: DRIVE,
        institution_id: INST_A,
        company_id: COMPANY,
        drive_code: "DEMO_OPEN_2026",
        title: "DEMO Open Campus Drive",
        job_role: "Software Engineer",
        job_location: "DEMO Campus",
        status: "OPEN",
        drive_start_at: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ],
    eligibilityGenerations: [{ drive_id: DRIVE, rule_version: 1 }],
    eligibilitySnapshots: [{ drive_id: DRIVE, student_id: STUDENT, rule_version: 1, eligible: true }],
    registrations: [{ drive_id: DRIVE, student_id: STUDENT, status: "REGISTERED" }],
    attendance: [],
    finalSelectionHeaders: [{ id: "4b59a1bb-ff31-4c85-9c88-9054f4ba29a9", drive_id: DRIVE, status: "PUBLISHED" }],
    finalSelectionResults: [
      {
        final_selection_id: "4b59a1bb-ff31-4c85-9c88-9054f4ba29a9",
        drive_id: DRIVE,
        student_id: STUDENT,
        status: "SELECTED",
      },
    ],
    offers: [
      {
        id: OFFER,
        drive_id: DRIVE,
        company_id: COMPANY,
        student_id: STUDENT,
        status: "ACCEPTED",
        published_at: "2026-09-30T06:00:00Z",
        offer_date: "2026-09-30",
        expected_joining_date: "2026-12-15",
      },
    ],
    joinings: [
      {
        id: JOINING,
        offer_id: OFFER,
        drive_id: DRIVE,
        company_id: COMPANY,
        student_id: STUDENT,
        status: "JOINED",
        actual_joining_date: "2026-10-01",
        finalized_at: "2026-09-30T07:00:00Z",
      },
    ],
    assessmentResults: [],
    selectionDecisions: [],
    students: [
      {
        id: STUDENT,
        full_name: "Demo Student",
        register_number: "REG-DEMO",
        institution_id: INST_A,
      },
    ],
    ...overrides,
  };
}

describe("placement student journey identity", () => {
  const service = readFileSync(
    path.resolve(process.cwd(), "src/server/services/placement/reports.ts"),
    "utf8",
  );

  it("keeps a journey when the direct profile lookup would have returned nothing", () => {
    const rows = buildStudentJourneyRows(facts({ students: [] }), parsePlacementReportQuery({}));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      student_id: STUDENT,
      drive_code: "DEMO_OPEN_2026",
      final_selection: "SELECTED",
      full_name: "",
      register_number: "",
    });
    expect(rows[0]!.offers[0]).toMatchObject({ status: "ACCEPTED" });
    expect(rows[0]!.offers[0]!.joining).toMatchObject({ status: "JOINED", actual_joining_date: "2026-10-01" });
  });

  it("uses only name and register number from the same institution", () => {
    const named = buildStudentJourneyRows(facts(), parsePlacementReportQuery({}))[0]!;
    expect(named.full_name).toBe("Demo Student");
    expect(named.register_number).toBe("REG-DEMO");
    expect(named).not.toHaveProperty("official_email");
    expect(named).not.toHaveProperty("phone");

    const foreign = buildStudentJourneyRows(
      facts({
        students: [
          {
            id: STUDENT,
            full_name: "Other Institution Student",
            register_number: "REG-OTHER",
            institution_id: INST_B,
          },
        ],
      }),
      parsePlacementReportQuery({}),
    )[0]!;
    expect(foreign.full_name).toBe("");
    expect(foreign.register_number).toBe("");
    expect(foreign.drive_code).toBe("DEMO_OPEN_2026");
  });

  it("exports the journey row instead of a headers-only file and keeps offer grain", () => {
    const row = buildStudentJourneyRows(facts(), parsePlacementReportQuery({}))[0]!;
    const secondOffer = {
      ...facts().offers[0]!,
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      status: "DECLINED" as const,
      published_at: "2026-09-29T00:00:00Z",
    };
    const multi = buildStudentJourneyRows(
      facts({
        offers: [facts().offers[0]!, secondOffer],
        joinings: facts().joinings,
      }),
      parsePlacementReportQuery({}),
    )[0]!;
    expect(multi.offers).toHaveLength(2);

    const csv = formatPlacementStudentJourneyReportCsv([
      { ...row, full_name: "=Demo Student" },
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]).toContain("Register Number");
    expect(lines[0]).not.toMatch(/email|phone|date of birth|address/i);
    expect(lines[1]).toContain("DEMO Open Campus Drive");
    expect(lines[1]).toContain("Accepted");
    expect(lines[1]).toContain("Joined");
    expect(lines[1]).toContain("2026-10-01");
    expect(lines[1]).toContain("'=Demo Student");

    const multiCsv = formatPlacementStudentJourneyReportCsv([multi]);
    expect(multiCsv.replace(/^\uFEFF/, "").trim().split(/\r?\n/)).toHaveLength(3);
  });

  it("denies students and wrong-module roles, and does not read student_profiles", () => {
    expect(canViewPlacementReports(["STUDENT"])).toBe(false);
    expect(canViewPlacementReports([], [{ module: "ACADEMICS", role: "MODULE_ADMIN" }])).toBe(false);
    expect(canViewPlacementReports(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canViewPlacementReports([], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }])).toBe(true);
    expect(service).toContain("requirePlacementOperator");
    expect(service).not.toContain('from("student_profiles")');
  });
});
