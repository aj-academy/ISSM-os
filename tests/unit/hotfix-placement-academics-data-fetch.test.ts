import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Hotfix: placement + academics data fetch", () => {
  const dataSvc = read("src/server/services/global-admin/platform-data.ts");
  const pagination = read("src/components/data-table/data-table-pagination.tsx");
  const staffInvite = read("src/server/services/academic-mapping/staff-invite.ts");
  const options = read("src/server/services/academic-mapping/options.ts");
  const workspace = read("src/components/academic/academics-team-workspace.tsx");
  const dataWorkspace = read("src/components/super-admin/platform-data-workspace.tsx");
  const wizard = read("src/components/academic/academics-staff-invite-wizard.tsx");
  const scopesPage = read("src/app/(protected)/academics/admin/scopes/page.tsx");

  const candidatesFn = dataSvc.slice(
    dataSvc.indexOf("export async function listPlatformCandidates"),
    dataSvc.indexOf("export type PlatformPlacementOutcomesDto"),
  );
  const offersFn = dataSvc.slice(
    dataSvc.indexOf("export async function listPlatformOffers"),
    dataSvc.indexOf("export async function listPlatformBatches"),
  );
  const companiesFn = dataSvc.slice(
    dataSvc.indexOf("export async function listPlatformCompanies"),
    dataSvc.indexOf("export async function listPlatformDrives"),
  );
  const drivesFn = dataSvc.slice(
    dataSvc.indexOf("export async function listPlatformDrives"),
    dataSvc.indexOf("export async function listPlatformCandidates"),
  );

  it("loads placement registrations without student_profiles embed", () => {
    expect(candidatesFn).not.toContain("student_profiles");
    expect(candidatesFn).toContain("placement_drives!placement_registrations_drive_id_fkey");
    expect(candidatesFn).toContain("loadPlacementJourneyStudentDisplays");
    expect(candidatesFn).toContain('query = query.eq("campus_id", campusId)');
    expect(candidatesFn).toContain("PLATFORM_DATA_DEFAULT_PAGE_SIZE");
    expect(candidatesFn).toContain(".range(from, to)");
  });

  it("loads placement offers without broken student/company embeds", () => {
    expect(offersFn).not.toContain("student_profiles");
    expect(offersFn).not.toContain("placement_companies(company_name)");
    expect(offersFn).toContain("company_id");
    expect(offersFn).toContain("loadPlacementJourneyStudentDisplays");
    expect(offersFn).toContain("companyNameByIds");
    expect(offersFn).toContain('query = query.eq("campus_id", campusId)');
    expect(offersFn).toContain(".range(from, to)");
  });

  it("loads companies institution-wide with server pagination", () => {
    expect(companiesFn).toContain('from("placement_companies")');
    expect(companiesFn).not.toContain("selectedCampusId");
    expect(companiesFn).toContain(".range(from, to)");
    expect(companiesFn).toContain("{ count: \"exact\" }");
  });

  it("loads drives with explicit company FK and no campus filter", () => {
    expect(drivesFn).toContain("placement_companies!placement_drives_company_id_fkey");
    expect(drivesFn).not.toContain("selectedCampusId");
    expect(drivesFn).toContain(".range(from, to)");
  });

  it("paginates with Previous/Next arrows disabled at bounds", () => {
    const navState = read("src/components/data-table/pagination-nav-state.ts");
    expect(pagination).toContain("‹ Previous");
    expect(pagination).toContain("Next ›");
    expect(pagination).toContain("paginationNavState");
    expect(navState).toContain("page <= 1");
    expect(navState).toContain("page >= safeTotalPages");
    expect(pagination).toContain('aria-label="Previous page"');
    expect(pagination).toContain('aria-label="Next page"');
    expect(dataSvc).toContain("PLATFORM_DATA_DEFAULT_PAGE_SIZE = 25");
    expect(dataWorkspace).toContain("DataTablePagination");
  });

  it("applies search and filters before pagination via URL page reset", () => {
    expect(dataWorkspace).toContain('updateParams({ q: value, page: "1" })');
    expect(dataWorkspace).toContain('page: "1"');
    expect(candidatesFn).toContain("journeyIdentityIdsMatchingSearch");
    expect(offersFn).toContain("journeyIdentityIdsMatchingSearch");
  });

  it("fetches academics team with explicit user_roles → users FK", () => {
    expect(staffInvite).toContain("users!user_roles_user_id_fkey!inner");
    expect(staffInvite).not.toMatch(/users!inner\(id, full_name/);
    expect(staffInvite).toContain("listAcademicsTeam");
    expect(staffInvite).toContain("resolveActorCampusId");
  });

  it("shows error state without empty state for Team / Staff Access", () => {
    expect(workspace).toContain("data-error-state");
    expect(workspace).toContain("data-empty-state");
    expect(workspace).toContain("{!loadError ? (");
    expect(workspace).toContain("No team members yet");
    expect(scopesPage).toContain("members = []");
  });

  it("scopes section/batch dropdowns to sections.campus_id / batches.campus_id", () => {
    expect(options).toContain('eq("campus_id", campusId)');
    expect(options).toContain('from("sections")');
    expect(options).toContain("resolveActorCampusId");
    expect(options).toContain('select("id, name, batch_id, semester_id, campus_id")');
    expect(options).toContain('from("programmes")');
    expect(options).toContain('from("semesters")');
    expect(options).toContain('from("academic_years")');
  });

  it("Add User collects personal + assignment fields and clears dependent dropdowns", () => {
    expect(wizard).toContain("Full Name");
    expect(wizard).toContain("Official Email");
    expect(wizard).toContain("phone");
    expect(wizard).toContain("Programme");
    expect(wizard).toContain("Academic Year");
    expect(wizard).toContain("Semester");
    expect(wizard).toContain("Section");
    expect(wizard).toContain("FACULTY_COORDINATOR");
    expect(wizard).toContain("next.sectionId = \"\"");
    expect(wizard).toContain("inviteAcademicsStaffAction");
    expect(wizard).not.toMatch(/status.*select|Status.*option/i);
  });

  it("denies non-authorized roles from academics staff invite path", () => {
    expect(staffInvite).toContain("requireAcademicAdmin");
    expect(wizard).not.toContain("MODULE_ADMIN");
    expect(wizard).not.toContain("PLACEMENT_COORDINATOR");
  });
});
