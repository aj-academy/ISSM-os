import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  facultyAssignmentGrantsSubjectAccess,
  findFacultySubjectAssignment,
  isAssignmentEffectiveOn,
  isCivilDate,
  type FacultyAccessAssignment,
  type FacultyAccessProfile,
  type FacultySubjectTarget,
} from "@/lib/academic/faculty-access";
import { AppError } from "@/lib/errors/app-error";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FACULTY = "f0000000-0000-4000-8000-000000000001";
const OTHER_FACULTY = "f0000000-0000-4000-8000-000000000002";

const profile: FacultyAccessProfile = { id: FACULTY, institution_id: INST_A, status: "ACTIVE" };

const target: FacultySubjectTarget = {
  institutionId: INST_A,
  programmeId: "prog-1",
  batchId: "batch-1",
  semesterId: "sem-1",
  sectionId: "sec-1",
  subjectId: "subject-a",
};

function assignment(overrides: Partial<FacultyAccessAssignment> = {}): FacultyAccessAssignment {
  return {
    id: "asg-1",
    institution_id: INST_A,
    faculty_profile_id: FACULTY,
    subject_id: "subject-a",
    programme_id: "prog-1",
    batch_id: "batch-1",
    semester_id: "sem-1",
    section_id: "sec-1",
    status: "ACTIVE",
    effective_from: "2026-06-01",
    effective_to: "2026-11-30",
    ...overrides,
  };
}

const ON = "2026-09-28";

describe("canonical faculty subject access rule", () => {
  it("FSA-A allows an ACTIVE profile with a valid active assignment for the exact subject", () => {
    expect(facultyAssignmentGrantsSubjectAccess(profile, assignment(), target, ON)).toBe(true);
  });

  it("FSA-B denies an INACTIVE faculty profile even with a valid assignment", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess({ ...profile, status: "INACTIVE" }, assignment(), target, ON),
    ).toBe(false);
  });

  it("FSA-C denies an ENDED assignment", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment({ status: "ENDED" }), target, ON),
    ).toBe(false);
  });

  it("FSA-D denies a date before effective_from", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment({ effective_from: "2026-09-29" }), target, ON),
    ).toBe(false);
  });

  it("FSA-E denies a date after effective_to", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment({ effective_to: "2026-09-27" }), target, ON),
    ).toBe(false);
  });

  it("FSA-D/E treats effective_from and effective_to as inclusive", () => {
    expect(isAssignmentEffectiveOn({ effective_from: ON, effective_to: null }, ON)).toBe(true);
    expect(isAssignmentEffectiveOn({ effective_from: "2026-01-01", effective_to: ON }, ON)).toBe(true);
  });

  it("FSA-F denies Subject B in the same section when assigned only Subject A", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment(), { ...target, subjectId: "subject-b" }, ON),
    ).toBe(false);
  });

  it("FSA-G denies the same subject in another section", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment(), { ...target, sectionId: "sec-2" }, ON),
    ).toBe(false);
  });

  it("FSA-G allows another section only when a separate valid assignment exists", () => {
    const rows = [assignment(), assignment({ id: "asg-2", section_id: "sec-2" })];
    expect(findFacultySubjectAssignment(profile, rows, { ...target, sectionId: "sec-2" }, ON)?.id).toBe(
      "asg-2",
    );
  });

  it("FSA-H denies a wrong semester", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment(), { ...target, semesterId: "sem-2" }, ON),
    ).toBe(false);
  });

  it("FSA-I denies a wrong batch", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment(), { ...target, batchId: "batch-2" }, ON),
    ).toBe(false);
  });

  it("FSA-J denies a wrong programme", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment(), { ...target, programmeId: "prog-2" }, ON),
    ).toBe(false);
  });

  it("FSA-K denies a wrong institution on the target, the assignment or the profile", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment(), { ...target, institutionId: INST_B }, ON),
    ).toBe(false);
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment({ institution_id: INST_B }), target, ON),
    ).toBe(false);
    expect(
      facultyAssignmentGrantsSubjectAccess({ ...profile, institution_id: INST_B }, assignment(), target, ON),
    ).toBe(false);
  });

  it("FSA-L allows an open-ended assignment when otherwise valid", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment({ effective_to: null }), target, "2030-01-01"),
    ).toBe(true);
  });

  it("denies another faculty member's assignment", () => {
    expect(
      facultyAssignmentGrantsSubjectAccess(
        profile,
        assignment({ faculty_profile_id: OTHER_FACULTY }),
        target,
        ON,
      ),
    ).toBe(false);
  });

  it("fails closed on malformed dates", () => {
    expect(isCivilDate("2026-02-30")).toBe(false);
    expect(isCivilDate("28-09-2026")).toBe(false);
    expect(facultyAssignmentGrantsSubjectAccess(profile, assignment(), target, "not-a-date")).toBe(false);
    expect(
      facultyAssignmentGrantsSubjectAccess(profile, assignment({ effective_from: "" }), target, ON),
    ).toBe(false);
  });
});

type Row = Record<string, unknown>;

const db = {
  session: {
    user: { id: "user-1", institution_id: INST_A, status: "ACTIVE" },
    roles: ["FACULTY"],
    moduleRoles: [],
  } as Record<string, unknown>,
  profile: null as Row | null,
  assignments: [] as Row[],
  today: ON as string | null,
  calls: [] as { table: string; eq: [string, unknown][] }[],
};

vi.mock("server-only", () => ({}));
vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser: async () => db.session,
  requireAcademicAdmin: async () => db.session,
  requireSuperAdmin: async () => db.session,
}));
vi.mock("@/server/services/timetable/timezone", () => ({
  institutionCivilToday: async () => db.today,
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    from(table: string) {
      const eq: [string, unknown][] = [];
      db.calls.push({ table, eq });
      const rows = () =>
        (table === "faculty_assignments" ? db.assignments : []).filter((row) =>
          eq.every(([column, value]) => row[column] === value),
        );
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          eq.push([column, value]);
          return builder;
        },
        maybeSingle: async () => ({
          data: table === "faculty_profiles" ? db.profile : null,
          error: null,
        }),
        then: (resolve: (value: { data: Row[]; error: null }) => unknown) =>
          resolve({ data: rows(), error: null }),
      };
      return builder;
    },
  }),
}));

async function loadHelper() {
  const mod = await import("@/server/authz/academic-access");
  return mod.assertFacultySubjectAccess;
}

async function expectForbidden(promise: Promise<unknown>) {
  await expect(promise).rejects.toBeInstanceOf(AppError);
  await promise.catch((error: AppError) => expect(error.code).toBe("FORBIDDEN"));
}

describe("assertFacultySubjectAccess (server helper)", () => {
  beforeEach(() => {
    db.session = {
      user: { id: "user-1", institution_id: INST_A, status: "ACTIVE" },
      roles: ["FACULTY"],
      moduleRoles: [],
    };
    db.profile = { id: FACULTY, institution_id: INST_A, status: "ACTIVE" };
    db.assignments = [assignment() as unknown as Row];
    db.today = ON;
    db.calls = [];
  });

  it("allows a valid assignment and returns it with the resolved institution date", async () => {
    const assertFacultySubjectAccess = await loadHelper();
    const result = await assertFacultySubjectAccess(target);
    expect(result.assignment.id).toBe("asg-1");
    expect(result.onDate).toBe(ON);
    expect(result.facultyProfileId).toBe(FACULTY);
  });

  it("filters the assignment query by status, institution, class and subject", async () => {
    const assertFacultySubjectAccess = await loadHelper();
    await assertFacultySubjectAccess(target);
    const query = db.calls.find((call) => call.table === "faculty_assignments");
    expect(Object.fromEntries(query?.eq ?? [])).toEqual({
      faculty_profile_id: FACULTY,
      status: "ACTIVE",
      institution_id: INST_A,
      programme_id: "prog-1",
      batch_id: "batch-1",
      semester_id: "sem-1",
      section_id: "sec-1",
      subject_id: "subject-a",
    });
  });

  it("denies an ACTIVE user whose faculty profile is INACTIVE", async () => {
    db.profile = { id: FACULTY, institution_id: INST_A, status: "INACTIVE" };
    const assertFacultySubjectAccess = await loadHelper();
    await expectForbidden(assertFacultySubjectAccess(target));
  });

  it("denies a user without a faculty profile", async () => {
    db.profile = null;
    const assertFacultySubjectAccess = await loadHelper();
    await expectForbidden(assertFacultySubjectAccess(target));
  });

  it("denies a target in another institution before querying assignments", async () => {
    const assertFacultySubjectAccess = await loadHelper();
    await expectForbidden(assertFacultySubjectAccess({ ...target, institutionId: INST_B }));
    expect(db.calls).toHaveLength(0);
  });

  it("denies the wrong subject in the same section", async () => {
    const assertFacultySubjectAccess = await loadHelper();
    await expectForbidden(assertFacultySubjectAccess({ ...target, subjectId: "subject-b" }));
  });

  it("uses a supplied assessment date instead of today", async () => {
    const assertFacultySubjectAccess = await loadHelper();
    await expectForbidden(assertFacultySubjectAccess({ ...target, onDate: "2026-12-15" }));
    const result = await assertFacultySubjectAccess({ ...target, onDate: "2026-06-01" });
    expect(result.onDate).toBe("2026-06-01");
  });

  it("does not bypass for Academic admins", async () => {
    db.session = {
      user: { id: "user-1", institution_id: INST_A, status: "ACTIVE" },
      roles: ["GLOBAL_SUPER_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
    };
    db.profile = null;
    const assertFacultySubjectAccess = await loadHelper();
    await expectForbidden(assertFacultySubjectAccess(target));
  });

  it("rejects a malformed supplied date", async () => {
    const assertFacultySubjectAccess = await loadHelper();
    await expect(assertFacultySubjectAccess({ ...target, onDate: "2026-13-01" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("fails closed when the institution timezone is not configured", async () => {
    db.today = null;
    const assertFacultySubjectAccess = await loadHelper();
    await expect(assertFacultySubjectAccess(target)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});

describe("FSA-M existing Academics faculty checks are unchanged", () => {
  const root = process.cwd();
  const read = (relative: string) => readFileSync(path.join(root, relative), "utf8");
  const academicAccess = read("src/server/authz/academic-access.ts");

  it("keeps the section-only helper class-scoped for existing callers", () => {
    const body = academicAccess.slice(
      academicAccess.indexOf("export async function assertFacultySectionAccess"),
      academicAccess.indexOf("export async function assertFacultySubjectAccess"),
    );
    expect(body).toContain("row.section_id === input.sectionId");
    expect(body).not.toContain("subject_id");
  });

  it("keeps Attendance on assertFacultyAssignmentAccess", () => {
    expect(read("src/server/services/attendance/sessions.ts")).toContain("assertFacultyAssignmentAccess");
    expect(read("src/server/services/attendance/faculty-workspace.ts")).toContain(
      "assertFacultyAssignmentAccess",
    );
    expect(read("src/server/authz/attendance-access.ts")).toContain("assertFacultyAssignmentAccess");
  });

  it("does not redefine faculty, coordinator, admin or student DB helpers in a new migration", () => {
    const dir = path.join(root, "supabase/migrations");
    const redefining = readdirSync(dir)
      .filter((file) => file.endsWith(".sql"))
      .filter((file) =>
        /create or replace function public\.(faculty_has_assignment|coordinator_has_scope|is_academic_admin|current_student_profile_id|current_faculty_profile_id)\(/i.test(
          readFileSync(path.join(dir, file), "utf8"),
        ),
      )
      .sort();
    expect(redefining).toEqual([
      "20260912200000_academic_enrolments_faculty_assignments.sql",
      "20260915120000_phase08b_inactive_session_rls.sql",
      "20260917180000_phase08f_global_super_admin.sql",
    ]);
  });

  it("uses only the authenticated server client and no service-role or hard-coded identities", () => {
    const helper = read("src/lib/academic/faculty-access.ts");
    for (const source of [academicAccess, helper]) {
      expect(source).not.toMatch(/service[_-]?role|createAdminClient|SUPABASE_SERVICE_ROLE_KEY/i);
      expect(source).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
    }
    expect(academicAccess.startsWith('import "server-only";')).toBe(true);
  });
});
