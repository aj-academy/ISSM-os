import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { summarizePlacementDriveReport } from "@/lib/placement/reports-aggregate";
import {
  expandStudentJourneyRowsForCsv,
  placementCompanyReportHeaders,
  placementCompanyReportValues,
  placementDriveReportHeaders,
  placementDriveReportValues,
  placementStudentJourneyReportHeaders,
} from "@/lib/placement/reports-export";
import { buildPlacementReportWorkbook } from "@/lib/placement/reports-workbook";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

const company: PlacementCompanyReportRow = {
  company_id: "11111111-1111-4111-8111-111111111111",
  company_name: "Achievers Journal",
  company_status: "ACTIVE",
  drive_count: 2,
  eligible_students: 20,
  registered_students: 11,
  present_students: 9,
  final_selected_students: 4,
  offers_issued: 3,
  offers_accepted: 2,
  awaiting_joining: 1,
  joined: 1,
  not_joined: 0,
};

const drive: PlacementDriveReportRow = {
  drive_id: "22222222-2222-4222-8222-222222222222",
  drive_code: "DRV-1",
  drive_title: "October Drive",
  company_id: company.company_id,
  company_name: company.company_name,
  job_role: "Analyst",
  location: "Chennai",
  drive_status: "OPEN",
  drive_start_at: "2026-10-04T18:29:00.000Z",
  eligible_students: 20,
  registered_students: 11,
  present_students: 9,
  final_selected_students: 4,
  offers_issued: 3,
  offers_accepted: 2,
  awaiting_joining: 1,
  joined: 1,
  not_joined: 0,
};

const journey: PlacementStudentJourneyRow = {
  student_id: "33333333-3333-4333-8333-333333333333",
  full_name: "Aarav Krishnan",
  register_number: "REG001",
  drive_id: drive.drive_id,
  drive_code: drive.drive_code,
  drive_title: drive.drive_title,
  company_id: company.company_id,
  company_name: company.company_name,
  eligibility: "ELIGIBLE",
  registration: "REGISTERED",
  attendance: "PRESENT",
  assessment: "NO_ASSESSMENT",
  selection_summary: null,
  final_selection: "SELECTED",
  offer_count: 2,
  offers: [
    {
      offer_id: "44444444-4444-4444-8444-444444444444",
      status: "ACCEPTED",
      published_at: "2026-10-06T00:00:00.000Z",
      offer_date: "2026-10-06",
      expected_joining_date: "2026-11-01",
      joining: {
        joining_id: "55555555-5555-4555-8555-555555555555",
        status: "JOINED",
        actual_joining_date: "2026-11-02",
        finalized_at: "2026-11-02T00:00:00.000Z",
      },
    },
    {
      offer_id: "66666666-6666-4666-8666-666666666666",
      status: "DECLINED",
      published_at: "2026-10-07T00:00:00.000Z",
      offer_date: "2026-10-07",
      expected_joining_date: null,
      joining: null,
    },
  ],
};

const summary = summarizePlacementDriveReport([drive]);

async function load(bytes: Uint8Array) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as Parameters<ExcelJS.Xlsx["load"]>[0]);
  return workbook;
}

function texts(sheet: ExcelJS.Worksheet) {
  const values: string[] = [];
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      if (cell.value !== null && cell.value !== undefined) values.push(String(cell.value));
    });
  });
  return values.join("\n");
}

describe("placement report workbook", () => {
  it("builds one professional sheet for the current report", async () => {
    const bytes = await buildPlacementReportWorkbook({
      periodLabel: "October 2026",
      generatedAt: "4 Oct 2026, 14:48",
      summary,
      includeSummarySheet: false,
      tables: [
        {
          name: "Company-wise",
          reportLabel: "Company-wise",
          headers: placementCompanyReportHeaders(),
          rows: [placementCompanyReportValues(company)],
        },
      ],
    });
    const workbook = await load(bytes);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Company-wise"]);
    const sheet = workbook.getWorksheet("Company-wise");
    expect(sheet).toBeTruthy();
    expect(sheet?.getRow(1).getCell(1).value).toBe("ISSM");
    expect(sheet?.getRow(1).font?.bold).toBe(true);
    expect(texts(sheet!)).toContain("October 2026");
    expect(texts(sheet!)).toContain("Achievers Journal");
    expect(texts(sheet!)).toContain("Eligible");
    expect(texts(sheet!)).not.toContain("Actions");
    expect(texts(sheet!)).not.toMatch(UUID_RE);
    expect(sheet?.autoFilter).toBeTruthy();
    expect(sheet?.views?.[0]?.state).toBe("frozen");
    let headerRow = 0;
    sheet?.eachRow((row, rowNumber) => {
      if (row.getCell(1).value === "Company") headerRow = rowNumber;
    });
    expect(headerRow).toBeGreaterThan(1);
    expect(sheet?.getRow(headerRow).getCell(1).font?.bold).toBe(true);
  });

  it("puts the same period on Summary, Company, Drive, and Student Journey sheets", async () => {
    const studentRows = expandStudentJourneyRowsForCsv([journey]);
    expect(studentRows).toHaveLength(2);
    const bytes = await buildPlacementReportWorkbook({
      periodLabel: "28 Sep – 4 Oct 2026",
      generatedAt: "4 Oct 2026, 14:48",
      summary,
      includeSummarySheet: true,
      tables: [
        {
          name: "Company-wise",
          reportLabel: "Company-wise",
          headers: placementCompanyReportHeaders(),
          rows: [placementCompanyReportValues(company)],
        },
        {
          name: "Drive-wise",
          reportLabel: "Drive-wise",
          headers: placementDriveReportHeaders(),
          rows: [placementDriveReportValues(drive, () => "2026-10-04")],
        },
        {
          name: "Student Journey",
          reportLabel: "Student Journey",
          headers: placementStudentJourneyReportHeaders(),
          rows: studentRows,
        },
      ],
    });
    const workbook = await load(bytes);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Summary",
      "Company-wise",
      "Drive-wise",
      "Student Journey",
    ]);
    for (const name of ["Summary", "Company-wise", "Drive-wise", "Student Journey"]) {
      const sheet = workbook.getWorksheet(name);
      expect(texts(sheet!)).toContain("28 Sep – 4 Oct 2026");
      expect(texts(sheet!)).not.toContain("Actions");
      expect(texts(sheet!)).not.toMatch(UUID_RE);
    }
    expect(texts(workbook.getWorksheet("Summary")!)).toContain("Awaiting Joining");
    expect(texts(workbook.getWorksheet("Summary")!)).toContain("Joined");
    expect(texts(workbook.getWorksheet("Drive-wise")!)).toContain("October Drive");
    expect(texts(workbook.getWorksheet("Drive-wise")!)).toContain("2026-10-04");
    expect(texts(workbook.getWorksheet("Student Journey")!)).toContain("Aarav Krishnan");
    const journeyText = texts(workbook.getWorksheet("Student Journey")!);
    expect(journeyText.match(/Aarav Krishnan/g)?.length).toBe(2);
    expect(summary.eligible).toBe(20);
    expect(summary.offersIssued).toBe(3);
    expect(summary.joined).toBe(1);
  });
});
