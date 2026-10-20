import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nextSortParam, parseSortParam } from "@/components/data-table/table-sort-header";
import { postgrestIlikeOr } from "@/lib/super-admin/postgrest-search";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin Data workspace redesign — Phase B", () => {
  const dataSvc = read("src/server/services/global-admin/platform-data.ts");
  const workspace = read("src/components/super-admin/platform-data-workspace.tsx");
  const overview = read("src/components/super-admin/platform-data-overview.tsx");
  const overviewPage = read("src/app/(protected)/super-admin/data/page.tsx");
  const admissions = read("src/app/(protected)/super-admin/data/admissions/page.tsx");
  const academics = read("src/app/(protected)/super-admin/data/academics/page.tsx");
  const placements = read("src/app/(protected)/super-admin/data/placements/page.tsx");
  const nav = read("src/components/data-table/data-workspace-nav.tsx");
  const search = read("src/components/data-table/data-table-search.tsx");
  const headerFilter = read("src/components/data-table/table-header-filter.tsx");
  const headerFilterCompat = read("src/components/super-admin/table-header-filter.tsx");
  const usersWorkspace = read("src/components/super-admin/users-workspace.tsx");

  it("categorizes Admissions into Leads, Applications, Confirmations, Handovers", () => {
    expect(admissions).toContain('key: "leads"');
    expect(admissions).toContain('key: "applications"');
    expect(admissions).toContain('key: "confirmations"');
    expect(admissions).toContain('key: "handovers"');
    expect(dataSvc).toContain("listPlatformHandovers");
    expect(dataSvc).toContain("student_academic_enrolments.sections.campus_id");
  });

  it("categorizes Academics into campus datasets plus Shared Masters", () => {
    for (const key of [
      "students",
      "faculty",
      "batches",
      "sections",
      "enrolments",
      "attendance",
      "assessments",
      "masters",
    ]) {
      expect(academics).toContain(`key: "${key}"`);
    }
    expect(dataSvc).toContain("listPlatformEnrolments");
    expect(dataSvc).toContain("listPlatformAttendance");
    expect(dataSvc).toContain("listPlatformAssessments");
    expect(dataSvc).toContain("listPlatformProgrammes");
    expect(academics).toContain("Institution-wide");
  });

  it("categorizes Placements with campus registrations/offers and institution companies/drives", () => {
    expect(placements).toContain('key: "registrations"');
    expect(placements).toContain('key: "offers"');
    expect(placements).toContain('key: "companies"');
    expect(placements).toContain('key: "drives"');
    expect(dataSvc).toContain("listPlatformOffers");
    expect(placements).toContain("Institution-wide");
  });

  it("keeps campus-owned lists filtered by selected campus and shared lists unfiltered", () => {
    expect(dataSvc).toContain('query = query.eq("campus_id", campusId)');
    expect(dataSvc).toContain('query = query.eq("current_campus_id", campusId)');
    expect(dataSvc).toContain("listPlatformCompanies");
    expect(dataSvc).toContain("listPlatformDrives");
    expect(dataSvc).toContain("listPlatformProgrammes");
    // Companies/drives/programmes must not bind campus_id on their primary query path
    const companiesFn = dataSvc.slice(
      dataSvc.indexOf("export async function listPlatformCompanies"),
      dataSvc.indexOf("export async function listPlatformDrives"),
    );
    expect(companiesFn).not.toContain("selectedCampusId");
    const drivesFn = dataSvc.slice(
      dataSvc.indexOf("export async function listPlatformDrives"),
      dataSvc.indexOf("export async function listPlatformCandidates"),
    );
    expect(drivesFn).not.toContain("selectedCampusId");
  });

  it("uses header filters, search, sort, pagination, and URL dataset state", () => {
    expect(workspace).toContain("TableHeaderFilter");
    expect(workspace).toContain("DataTableSearch");
    expect(workspace).toContain("TableSortHeader");
    expect(workspace).toContain("DataTablePagination");
    expect(workspace).toContain('datasetParam = "dataset"');
    expect(workspace).toContain('from "next/link"');
    expect(workspace).toContain("role=\"tab\"");
    expect(workspace).toContain("scroll={false}");
    expect(workspace).toContain("data-mobile-cards");
    expect(workspace).toContain("data-error-state");
    expect(workspace).toContain("data-empty-state");
    expect(search).toContain("debounceMs");
    expect(search).toContain("Clear search");
    expect(headerFilter).toContain("Escape");
    expect(headerFilterCompat).toContain('@/components/data-table/table-header-filter');
    expect(dataSvc).toContain("PLATFORM_DATA_DEFAULT_PAGE_SIZE = 25");
    expect(dataSvc).toContain('order("id", { ascending: true })');
    expect(dataSvc).toContain(
      "admission_applicants!admission_applications_applicant_id_fkey",
    );
  });

  it("shows scope badges and data workspace navigation", () => {
    expect(workspace).toContain("ScopeBadge");
    expect(overviewPage).toContain("DataWorkspaceNav");
    expect(overviewPage).toContain("Data Oversight");
    expect(nav).toContain("/super-admin/data/admissions");
    expect(nav).toContain("/super-admin/data/academics");
    expect(nav).toContain("/super-admin/data/placements");
    expect(overview).toContain("Institution-wide");
  });

  it("preserves error vs empty separation", () => {
    expect(workspace).toContain("data-error-state");
    expect(workspace).toContain("data-empty-state");
    expect(overviewPage).toContain("overview && !loadError");
    expect(dataSvc).toContain('throw new AppError("INTERNAL_ERROR"');
    expect(dataSvc).not.toContain("catch {\n    return emptyList");
  });

  it("cycles sort params stably", () => {
    expect(parseSortParam("name")).toEqual({ key: "name", direction: "asc" });
    expect(parseSortParam("-created_at")).toEqual({ key: "created_at", direction: "desc" });
    expect(nextSortParam("name", null)).toBe("name");
    expect(nextSortParam("name", "name")).toBe("-name");
    expect(nextSortParam("name", "-name")).toBe("");
  });

  it("keeps safe search escaping for the Phase B matrix", () => {
    const cases = [
      "John",
      "person@example.com",
      "O'Connor",
      "Anne-Marie",
      "Smith, John",
      "Test (QA)",
      "100%",
      "QA_USER",
      "*",
      "   ",
    ];
    for (const input of cases) {
      const filter = postgrestIlikeOr(["full_name", "email"], input);
      if (!input.trim()) {
        expect(filter).toBeNull();
        continue;
      }
      expect(filter).toContain('.ilike."%');
      expect(filter).not.toMatch(/ilike\.%[^"]/);
    }
    expect(dataSvc).toContain("postgrestIlikeOr");
    expect(dataSvc).not.toContain("ilike.%${");
  });

  it("does not regress Phase A Users workspace", () => {
    expect(usersWorkspace).toContain("USER_DIRECTORY_CATEGORIES");
    expect(usersWorkspace).toContain("TableHeaderFilter");
    expect(usersWorkspace).toContain("module-admins");
    expect(read("src/app/(protected)/super-admin/users/page.tsx")).toContain("UsersWorkspace");
  });

  it("stays third-campus ready without ALU/MUST hardcoding in Data pages", () => {
    for (const src of [admissions, academics, placements, overviewPage, dataSvc]) {
      expect(src).not.toMatch(/Alagappa|Malaysian|ALU|MUST/);
    }
  });
});
