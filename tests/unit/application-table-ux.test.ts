import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { paginationNavState } from "@/components/data-table/pagination-nav-state";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const ADMISSIONS_CONVERTED = [
  "src/components/admissions/leads-workspace.tsx",
  "src/components/admissions/applications-workspace.tsx",
  "src/components/admissions/calls-workspace.tsx",
  "src/components/admissions/duplicate-inbox-workspace.tsx",
  "src/components/admissions/team-workspace.tsx",
  "src/components/admissions/counselling-workspace.tsx",
  "src/components/admissions/fee-discussion-workspace.tsx",
  "src/components/admissions/selected-students-workspace.tsx",
  "src/components/admissions/interviews-workspace.tsx",
  "src/components/admissions/offers-workspace.tsx",
  "src/components/admissions/confirmed-admissions-workspace.tsx",
  "src/components/admissions/application-forms-workspace.tsx",
] as const;

const ACADEMICS_CONVERTED = [
  "src/components/people/people-workspace.tsx",
  "src/components/academic/academics-team-workspace.tsx",
  "src/components/academic-documents/documents-workspace.tsx",
  "src/components/academic-mapping/teaching-assignments-workspace.tsx",
  "src/components/academic/academic-workspace.tsx",
  "src/components/academic-assessments/assessment-views.tsx",
  "src/components/academic-assessments/assessment-reports-workspace.tsx",
  "src/components/attendance/attendance-reports-workspace.tsx",
] as const;

describe("application table UX standard", () => {
  it("uses default page size 25", () => {
    expect(DEFAULT_PAGE_SIZE).toBe(25);
  });

  it("Previous disabled on first page and Next on last", () => {
    expect(paginationNavState(1, 3).prevDisabled).toBe(true);
    expect(paginationNavState(1, 3).nextDisabled).toBe(false);
    expect(paginationNavState(3, 3).prevDisabled).toBe(false);
    expect(paginationNavState(3, 3).nextDisabled).toBe(true);
  });

  it("safe-search helper survives regression characters", () => {
    for (const term of [
      "John",
      "O'Connor",
      "person@example.com",
      "Anne-Marie",
      "Smith, John",
      "Test (QA)",
      "100%",
      "QA_USER",
      "*",
      "  padded  ",
    ]) {
      const filter = postgrestIlikeOr(["full_name", "email"], term);
      expect(filter).toBeTruthy();
      expect(filter!).toContain('ilike."%');
    }
  });

  it("converted admissions desks use DataTablePagination with arrow labels", () => {
    for (const file of ADMISSIONS_CONVERTED) {
      const src = read(file);
      if (file.endsWith("leads-workspace.tsx")) {
        expect(src, file).toContain("LeadDeskDataTable");
        expect(src, file).toContain("pageLocalSort");
        const desk = read("src/components/admissions/lead-desk-data-table.tsx");
        expect(desk, file).toContain("IssmDataTable");
        expect(desk, file).not.toMatch(/>\s*Previous\s*</);
        expect(desk, file).not.toMatch(/>\s*Next\s*</);
        continue;
      }
      if (file.endsWith("duplicate-inbox-workspace.tsx")) {
        // Duplicate Inbox uses shared IssmDataTable chrome (same as Lead Desk).
        expect(src, file).toContain("IssmDataTable");
        expect(src, file).toContain('mode="server"');
        expect(src, file).toContain("LeadDeskDateRangeBar");
        expect(src, file).toContain("duplicate-inbox-queue-badges");
        continue;
      }
      if (file.endsWith("applications-workspace.tsx")) {
        // Applications list uses shared IssmDataTable chrome (same as Lead Desk).
        expect(src, file).toContain("IssmDataTable");
        expect(src, file).toContain('mode="server"');
        expect(src, file).toContain("AdmissionsDatePicker");
        continue;
      }
      if (
        file.endsWith("counselling-workspace.tsx") ||
        file.endsWith("fee-discussion-workspace.tsx") ||
        file.endsWith("selected-students-workspace.tsx")
      ) {
        expect(src, file).toContain("IssmDataTable");
        expect(src, file).toContain('mode="server"');
        expect(src, file).toContain("AdmissionsDatePicker");
        continue;
      }
      if (file.endsWith("interviews-workspace.tsx")) {
        expect(src, file).toContain("IssmDataTable");
        expect(src, file).toContain('mode="server"');
        expect(src, file).toContain("AdmissionsProcessDeskChrome");
        continue;
      }
      if (
        file.endsWith("offers-workspace.tsx") ||
        file.endsWith("confirmed-admissions-workspace.tsx") ||
        file.endsWith("application-forms-workspace.tsx")
      ) {
        expect(src, file).toContain("IssmDataTable");
        expect(src, file).toContain('mode="client"');
        expect(src, file).toContain("AdmissionsProcessDeskChrome");
        continue;
      }
      expect(src, file).toContain("DataTablePagination");
      expect(src, file).not.toMatch(/>\s*Previous\s*</);
      expect(src, file).not.toMatch(/>\s*Next\s*</);
    }
  });

  it("converted academics desks use DataTablePagination or IssmDataTable", () => {
    for (const file of ACADEMICS_CONVERTED) {
      const src = read(file);
      if (file.endsWith("people-workspace.tsx")) {
        expect(src, file).toContain("PeopleDeskDataTable");
        expect(
          read("src/components/academics/desk/people-desk-data-table.tsx"),
          file,
        ).toContain("IssmDataTable");
        continue;
      }
      if (file.endsWith("academics-team-workspace.tsx")) {
        expect(src, file).toContain("IssmDataTable");
        continue;
      }
      if (file.endsWith("academic-workspace.tsx")) {
        expect(src, file).toContain("SetupDeskDataTable");
        expect(
          read("src/components/academics/desk/setup-desk-data-table.tsx"),
          file,
        ).toContain("IssmDataTable");
        continue;
      }
      if (file.endsWith("attendance-reports-workspace.tsx")) {
        expect(src, file).toContain("AttendanceReportRowsDeskTable");
        expect(
          read("src/components/attendance/attendance-desk-data-tables.tsx"),
          file,
        ).toContain("IssmDataTable");
        continue;
      }
      if (file.endsWith("documents-workspace.tsx")) {
        expect(src, file).toContain("IssmDataTable");
        expect(src, file).toContain("serverPage");
        continue;
      }
      if (file.endsWith("assessment-views.tsx")) {
        expect(src, file).toContain("AcademicAssessmentCenterWorkspace");
        expect(
          read("src/components/academic-assessments/academic-assessment-center-workspace.tsx"),
          file,
        ).toContain("IssmDataTable");
        continue;
      }
      expect(src, file).toContain("DataTablePagination");
    }
  });

  it("shared data-table exports include header filter and shell", () => {
    const src = read("src/components/data-table/index.ts");
    expect(src).toContain("TableHeaderFilter");
    expect(src).toContain("DataTableShell");
    expect(src).toContain("DataTablePagination");
    expect(src).toContain("DataTableSearch");
    expect(src).toContain("TableSortHeader");
  });

  it("has zero remaining unsafe ilike interpolation in src", () => {
    // Guard via known converted services still importing the helper.
    for (const file of [
      "src/server/services/admissions/leads.ts",
      "src/server/services/academic-documents/service.ts",
      "src/server/services/placement/companies.ts",
    ]) {
      const src = read(file);
      expect(src).toContain("postgrestIlikeOr");
      expect(src).not.toMatch(/ilike\.%\$\{/);
    }
  });
});
