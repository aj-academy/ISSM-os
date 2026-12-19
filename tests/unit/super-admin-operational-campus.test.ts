import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  academicDatasetCampusFilter,
  mergeOperationalUserIds,
  operationalPersonIncluded,
  pageOperationalRows,
} from "@/lib/super-admin/operational-campus";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const ALU = "11111111-1111-4111-8111-111111111111";
const MUST = "22222222-2222-4222-8222-222222222222";
const THIRD = "33333333-3333-4333-8333-333333333333";

describe("Super Admin operational campus oversight", () => {
  const academics = read("src/server/services/global-admin/platform-data.ts");
  const access = read("src/server/services/global-admin/platform-access.ts");
  const usersPage = read("src/app/(protected)/super-admin/users/page.tsx");
  const accessPage = read("src/app/(protected)/super-admin/module-access/page.tsx");
  const adminsPage = read("src/app/(protected)/super-admin/admins/page.tsx");
  const storage = read("src/server/services/global-admin/platform-storage.ts");

  it("scopes batches and sections to the selected campus uuid", () => {
    for (const campusId of [ALU, MUST, THIRD]) {
      expect(academicDatasetCampusFilter("batches", campusId)).toEqual({
        column: "campus_id",
        value: campusId,
      });
      expect(academicDatasetCampusFilter("sections", campusId)).toEqual({
        column: "campus_id",
        value: campusId,
      });
    }
    expect(academics).toContain('academicDatasetCampusFilter("batches"');
    expect(academics).toContain('academicDatasetCampusFilter("sections"');
    expect(academics).not.toContain('code === "ALU"');
    expect(academics).not.toContain('code === "MUST"');
  });

  it("scopes assessments and attendance through the section campus", () => {
    expect(academicDatasetCampusFilter("assessments", MUST)).toEqual({
      column: "sections.campus_id",
      value: MUST,
    });
    expect(academicDatasetCampusFilter("attendance", ALU)).toEqual({
      column: "sections.campus_id",
      value: ALU,
    });
    expect(academics).toContain("sections!inner(campus_id)");
    expect(academics).toContain('academicDatasetCampusFilter("assessments"');
    expect(academics).toContain('academicDatasetCampusFilter("attendance"');
    expect(academics).toContain("academic_attendance_sessions");
  });

  it("leaves institution-wide masters unfiltered", () => {
    for (const dataset of ["programmes", "academicYears", "semesters", "subjects", "specializations"]) {
      expect(academicDatasetCampusFilter(dataset, THIRD)).toBeNull();
    }
    expect(storage).not.toContain("academicDatasetCampusFilter");
    expect(storage).not.toContain("selectedCampusId");
    expect(academics).toContain('from("admission_leads")');
    expect(academics).toContain('from("placement_companies")');
    expect(academics).toContain('from("placement_drives")');
  });

  it("includes staff by active campus grant and students by current campus", () => {
    const aluStaff = operationalPersonIncluded({
      staffCampusIds: [ALU],
      studentCurrentCampusId: null,
      selectedCampusId: ALU,
    });
    const aluStaffOnMust = operationalPersonIncluded({
      staffCampusIds: [ALU],
      studentCurrentCampusId: null,
      selectedCampusId: MUST,
    });
    const mustStudent = operationalPersonIncluded({
      staffCampusIds: [],
      studentCurrentCampusId: MUST,
      selectedCampusId: MUST,
    });
    const mustStudentOnAlu = operationalPersonIncluded({
      staffCampusIds: [],
      studentCurrentCampusId: MUST,
      selectedCampusId: ALU,
    });
    const gsaWithoutGrant = operationalPersonIncluded({
      staffCampusIds: [],
      studentCurrentCampusId: null,
      selectedCampusId: ALU,
    });
    const thirdCampusStaff = operationalPersonIncluded({
      staffCampusIds: [THIRD],
      studentCurrentCampusId: null,
      selectedCampusId: THIRD,
    });
    expect(aluStaff).toBe(true);
    expect(aluStaffOnMust).toBe(false);
    expect(mustStudent).toBe(true);
    expect(mustStudentOnAlu).toBe(false);
    expect(gsaWithoutGrant).toBe(false);
    expect(thirdCampusStaff).toBe(true);
    expect(mergeOperationalUserIds(["staff-alu"], ["student-must"])).toEqual(
      new Set(["staff-alu", "student-must"]),
    );
  });

  it("allows institution-wide GSA user detail across campuses while enforcing GSA, institution, REAL/TEST, and non-GSA boundaries", () => {
    const detailSection = access.slice(
      access.indexOf("export async function getPlatformUserDetail"),
      access.indexOf("export async function revokeModuleAccess"),
    );
    expect(detailSection).toContain("await requireGlobalSuperAdmin()");
    expect(detailSection).toContain("await assertSameInstitution(session.user.institution_id, userId)");
    expect(detailSection).toContain('.eq("institution_id", session.user.institution_id)');
    expect(detailSection).toContain('.eq("id", userId)');
    expect(detailSection).toContain("filterAuditLogsByDataClass");
    expect(detailSection).toContain('throw new AppError("NOT_FOUND", "User not found.")');
    expect(detailSection).not.toContain("selectedOperationalCampusId()");
    expect(access).not.toContain("listPlatformUsers(500)");
    expect(access).toContain("current_campus_id");
    expect(access).toContain("user_campus_access");

    const campusRoute = read("src/app/api/campus-view/route.ts");
    expect(campusRoute).toContain("Only Global Super Admin can view all campuses.");
    expect(campusRoute).toContain("status: 403");
  });

  it("fails closed when the campus list cannot be loaded and stays in the caller institution", () => {
    const source = read("src/server/services/campuses/access.ts");
    expect(source).toContain('.eq("institution_id", session.user.institution_id)');
    expect(source).toContain('throw new AppError("INTERNAL_ERROR", "Campuses could not be loaded.")');
    expect(source).not.toContain("if (error) return [];");
    const selector = read("src/components/layout/campus-selector.tsx");
    expect(selector).toContain('role="alert"');
    expect(selector).toContain("setError(result.message)");
  });

  it("pages the operational directory past 200 people", () => {
    const rows = Array.from({ length: 250 }, (_, index) => ({ id: String(index) }));
    const page = pageOperationalRows(rows, 9, 25);
    expect(page.total).toBe(250);
    expect(page.pageSize).toBe(25);
    expect(page.items).toHaveLength(25);
    expect(page.items[0]?.id).toBe("200");
    expect(page.totalPages).toBe(10);
    expect(usersPage).toContain("listOperationalPlatformUsers");
    // Module Admins assign UI uses listPlatformUsers(500); directory paging stays operational.
    expect(usersPage).toContain('category === "module-admins"');
    expect(usersPage).toContain("listPlatformUsers(500)");
    expect(accessPage).toContain('redirect("/super-admin/users?category=all")');
    expect(access).toContain("pageOperationalRows");
    expect(access).toContain("operationalPageBounds");
    expect(adminsPage).toContain('redirect("/super-admin/users?category=module-admins")');
  });
});
