import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { planVerifiedTestScopeMembershipGrants } from "@/server/identity/ensure-test-scope-membership";

function readSource(relPath: string): string {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("planVerifiedTestScopeMembershipGrants", () => {
  const ADMIN_SCOPE = "250895c2-43ef-42b0-b418-8b0830ad1fe3";
  const REAL_SCOPE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const FACULTY = "a8be48e6-a282-469e-a5dc-37bbad38173b";
  const OTHER_FACULTY = "752004f8-2d4b-4afd-a579-95f7353c7a41";
  const REAL_USER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  it("grants only verified TEST users into verified TEST scopes", () => {
    const plan = planVerifiedTestScopeMembershipGrants({
      scopes: [
        { id: ADMIN_SCOPE, kind: "TEST" },
        { id: REAL_SCOPE, kind: "REAL" },
      ],
      users: [
        { id: FACULTY, dataClass: "TEST", status: "ACTIVE" },
        { id: REAL_USER, dataClass: "REAL", status: "ACTIVE" },
        { id: OTHER_FACULTY, dataClass: "TEST", status: "INACTIVE" },
      ],
      requestedScopeIds: [ADMIN_SCOPE, REAL_SCOPE],
      requestedUserIds: [FACULTY, REAL_USER, OTHER_FACULTY],
    });

    expect(plan.scopeIds).toEqual([ADMIN_SCOPE]);
    expect(plan.userIds).toEqual([FACULTY]);
    expect(plan.pairs).toEqual([{ scope_id: ADMIN_SCOPE, user_id: FACULTY }]);
  });

  it("does not grant unrelated faculty when not requested", () => {
    const plan = planVerifiedTestScopeMembershipGrants({
      scopes: [{ id: ADMIN_SCOPE, kind: "TEST" }],
      users: [
        { id: FACULTY, dataClass: "TEST", status: "ACTIVE" },
        { id: OTHER_FACULTY, dataClass: "TEST", status: "ACTIVE" },
      ],
      requestedScopeIds: [ADMIN_SCOPE],
      requestedUserIds: [FACULTY],
    });
    expect(plan.pairs).toEqual([{ scope_id: ADMIN_SCOPE, user_id: FACULTY }]);
  });

  it("treats subject-faculty grant as profile-user scoped, not class-teacher privilege", () => {
    // Planner only creates membership pairs; Class Teacher vs subject semantics stay in roster queries.
    const subjectOnly = planVerifiedTestScopeMembershipGrants({
      scopes: [{ id: ADMIN_SCOPE, kind: "TEST" }],
      users: [{ id: FACULTY, dataClass: "TEST", status: "ACTIVE" }],
      requestedScopeIds: [ADMIN_SCOPE],
      requestedUserIds: [FACULTY],
    });
    expect(subjectOnly.pairs).toHaveLength(1);
    const campusSetup = readSource("src/server/services/academic-mapping/campus-setup.ts");
    const assignments = readSource("src/server/services/academic-mapping/assignments.ts");
    const rosters = readSource("src/server/services/academic-mapping/house-and-class-rosters.ts");
    expect(campusSetup).toContain("ensureVerifiedTestScopeMemberships");
    expect(campusSetup).toContain("assign_section_class_teacher");
    expect(campusSetup).toContain("assign_academic_house_mentor");
    expect(assignments).toContain("ensureVerifiedTestScopeMemberships");
    expect(rosters).toContain('eq("faculty_user_id", session.user.id)');
    expect(rosters).toContain("section_class_teacher_assignments");
    expect(rosters).toContain("academic_house_mentor_assignments");
    expect(rosters).not.toMatch(/faculty_assignments[\s\S]{0,200}listOwnClassTeacherRosters/);
  });

  it("wires enrolment creation to keep future TEST class-teacher scope aligned", () => {
    const enrolments = readSource("src/server/services/academic-mapping/enrolments.ts");
    expect(enrolments).toContain("ensureVerifiedTestScopeMemberships");
    expect(enrolments).toContain("section_class_teacher_assignments");
  });
});

describe("faculty roster authorization contract", () => {
  it("keeps Class Teacher and Mentor roster queries distinct from subject faculty", () => {
    const access = readSource("src/server/authz/academic-access.ts");
    expect(access).toContain("assertFacultyStudentAccess");
    expect(access).toContain("section_class_teacher_assignments");
    expect(access).toContain("academic_house_mentor_assignments");
    expect(access).toContain("getFacultyAssignmentsFromSession");
  });

  it("does not weaken assertFacultyStudentAccess helpers", () => {
    const access = readSource("src/server/authz/academic-access.ts");
    expect(access).toMatch(/throw new AppError\("FORBIDDEN", "You are not assigned to this student\."\)/);
  });
});
