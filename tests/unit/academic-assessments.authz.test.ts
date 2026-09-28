import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const scope = {
  programmeId: "prog-1",
  batchId: "batch-1",
  semesterId: "sem-1",
  sectionId: "sec-1",
  subjectId: "subject-a",
};

type Session = {
  user: { id: string; institution_id: string | null; status: string };
  roles: string[];
  moduleRoles: { module: string; role: string }[];
};

const state = {
  session: null as unknown as Session,
  coordinatorScopes: [] as {
    programmeId: string | null;
    batchId: string | null;
    semesterId: string | null;
    sectionId: string | null;
  }[],
  facultyAllowed: true,
  facultyCalls: [] as Record<string, unknown>[],
  timezone: "Asia/Kolkata" as string | null,
};

vi.mock("server-only", () => ({}));
vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser: async () => state.session,
}));
vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: async () => state.timezone,
}));
vi.mock("@/server/authz/academic-access", () => ({
  isAcademicAdminSession: (session: Session) =>
    session.roles.includes("GLOBAL_SUPER_ADMIN") ||
    session.roles.includes("SUPER_ADMIN") ||
    session.moduleRoles.some((row) => row.module === "ACADEMICS" && row.role === "MODULE_ADMIN"),
  loadCoordinatorScopes: async () => state.coordinatorScopes,
  assertFacultySubjectAccess: async (input: Record<string, unknown>) => {
    state.facultyCalls.push(input);
    if (!state.facultyAllowed) {
      const { AppError: Err } = await import("@/lib/errors/app-error");
      throw new Err("FORBIDDEN", "You are not assigned to this subject and class.");
    }
    return { assignment: { id: "asg-1" }, onDate: input.onDate };
  },
}));

function session(roles: string[], moduleRoles: Session["moduleRoles"] = []): Session {
  return { user: { id: "user-1", institution_id: INST_A, status: "ACTIVE" }, roles, moduleRoles };
}

async function load() {
  return import("@/server/authz/assessment-access");
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(AppError);
  await promise.catch((error: AppError) => expect(error.code).toBe(code));
}

beforeEach(() => {
  state.session = session(["FACULTY"]);
  state.coordinatorScopes = [];
  state.facultyAllowed = true;
  state.facultyCalls = [];
  state.timezone = "Asia/Kolkata";
});

describe("authorizeAcademicAssessmentAction — admin", () => {
  it("allows an Academics module admin with institution scope from the session", async () => {
    state.session = session(["MODULE_ADMIN"], [{ module: "ACADEMICS", role: "MODULE_ADMIN" }]);
    const { authorizeAcademicAssessmentAction } = await load();
    const actor = await authorizeAcademicAssessmentAction({ action: "CANCEL", scope, onDate: "2026-10-05" });
    expect(actor.role).toBe("ACADEMIC_ADMIN");
    expect(actor.scope.institutionId).toBe(INST_A);
    expect(state.facultyCalls).toHaveLength(0);
  });

  it("does not treat a MODULE_ADMIN of another module as Academic admin", async () => {
    state.session = session(["MODULE_ADMIN"], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]);
    const { authorizeAcademicAssessmentAction } = await load();
    await expectCode(
      authorizeAcademicAssessmentAction({ action: "CREATE", scope, onDate: "2026-10-05" }),
      "FORBIDDEN",
    );
  });

  it("denies a session without an institution", async () => {
    state.session = { ...session(["GLOBAL_SUPER_ADMIN"]), user: { id: "u", institution_id: null, status: "ACTIVE" } };
    const { authorizeAcademicAssessmentAction } = await load();
    await expectCode(
      authorizeAcademicAssessmentAction({ action: "CREATE", scope, onDate: "2026-10-05" }),
      "FORBIDDEN",
    );
  });
});

describe("authorizeAcademicAssessmentAction — coordinator", () => {
  it("allows a coordinator inside their programme-level scope, including cancel", async () => {
    state.session = session(["FACULTY_COORDINATOR"]);
    state.coordinatorScopes = [{ programmeId: "prog-1", batchId: null, semesterId: null, sectionId: null }];
    const { authorizeAcademicAssessmentAction } = await load();
    const actor = await authorizeAcademicAssessmentAction({ action: "CANCEL", scope, onDate: "2026-10-05" });
    expect(actor.role).toBe("FACULTY_COORDINATOR");
  });

  it("denies a coordinator scoped to a sibling section", async () => {
    state.session = session(["FACULTY_COORDINATOR"]);
    state.coordinatorScopes = [{ programmeId: "prog-1", batchId: "batch-1", semesterId: "sem-1", sectionId: "sec-2" }];
    const { authorizeAcademicAssessmentAction } = await load();
    await expectCode(
      authorizeAcademicAssessmentAction({ action: "CREATE", scope, onDate: "2026-10-05" }),
      "FORBIDDEN",
    );
  });

  it("falls back to the faculty assignment when a coordinator is also faculty outside scope", async () => {
    state.session = session(["FACULTY_COORDINATOR", "FACULTY"]);
    state.coordinatorScopes = [{ programmeId: "prog-2", batchId: null, semesterId: null, sectionId: null }];
    const { authorizeAcademicAssessmentAction } = await load();
    const actor = await authorizeAcademicAssessmentAction({ action: "CREATE", scope, onDate: "2026-10-05" });
    expect(actor.role).toBe("FACULTY");
  });
});

describe("authorizeAcademicAssessmentAction — faculty", () => {
  it("uses assertFacultySubjectAccess with the exact scope, session institution and assessment date", async () => {
    const { authorizeAcademicAssessmentAction } = await load();
    const actor = await authorizeAcademicAssessmentAction({ action: "CREATE", scope, onDate: "2026-10-05" });
    expect(actor.role).toBe("FACULTY");
    expect(state.facultyCalls).toEqual([{ institutionId: INST_A, ...scope, onDate: "2026-10-05" }]);
  });

  it("denies faculty without a matching assignment", async () => {
    state.facultyAllowed = false;
    const { authorizeAcademicAssessmentAction } = await load();
    await expectCode(
      authorizeAcademicAssessmentAction({ action: "SCHEDULE", scope, onDate: "2026-10-05" }),
      "FORBIDDEN",
    );
  });

  it("denies faculty cancel even with a valid assignment", async () => {
    const { authorizeAcademicAssessmentAction } = await load();
    await expectCode(
      authorizeAcademicAssessmentAction({ action: "CANCEL", scope, onDate: "2026-10-05" }),
      "FORBIDDEN",
    );
  });

  it.each(["UPDATE_DRAFT", "SCHEDULE", "RESCHEDULE", "COMPLETE"] as const)(
    "allows faculty %s with a valid assignment",
    async (action) => {
      const { authorizeAcademicAssessmentAction } = await load();
      await expect(authorizeAcademicAssessmentAction({ action, scope, onDate: "2026-10-05" })).resolves.toMatchObject({
        role: "FACULTY",
      });
    },
  );
});

describe("authorizeAcademicAssessmentReschedule", () => {
  it("authorizes faculty against the NEW start date, not the original", async () => {
    const { authorizeAcademicAssessmentReschedule } = await load();
    const actor = await authorizeAcademicAssessmentReschedule({ scope, newStartsAt: "2026-11-20T14:00" });
    expect(actor.role).toBe("FACULTY");
    expect(actor.onDate).toBe("2026-11-20");
    expect(state.facultyCalls).toEqual([{ institutionId: INST_A, ...scope, onDate: "2026-11-20" }]);
  });

  it("denies faculty not assigned on the new date", async () => {
    state.facultyAllowed = false;
    const { authorizeAcademicAssessmentReschedule } = await load();
    await expectCode(
      authorizeAcademicAssessmentReschedule({ scope, newStartsAt: "2026-12-15T09:00" }),
      "FORBIDDEN",
    );
    expect(state.facultyCalls[0]?.onDate).toBe("2026-12-15");
  });

  it("keeps Admin and Coordinator on their own scope rules", async () => {
    state.session = session(["FACULTY_COORDINATOR"]);
    state.coordinatorScopes = [{ programmeId: "prog-1", batchId: null, semesterId: null, sectionId: null }];
    const { authorizeAcademicAssessmentReschedule } = await load();
    const actor = await authorizeAcademicAssessmentReschedule({ scope, newStartsAt: "2026-11-20T14:00" });
    expect(actor.role).toBe("FACULTY_COORDINATOR");
    expect(state.facultyCalls).toHaveLength(0);
  });

  it("rejects a malformed new start", async () => {
    const { authorizeAcademicAssessmentReschedule } = await load();
    await expectCode(
      authorizeAcademicAssessmentReschedule({ scope, newStartsAt: "2026-11-31T09:00" }),
      "VALIDATION_ERROR",
    );
  });
});

describe("authorizeAcademicAssessmentAction — other roles and input", () => {
  it("denies students", async () => {
    state.session = session(["STUDENT"]);
    const { authorizeAcademicAssessmentAction } = await load();
    await expectCode(
      authorizeAcademicAssessmentAction({ action: "CREATE", scope, onDate: "2026-10-05" }),
      "FORBIDDEN",
    );
    expect(state.facultyCalls).toHaveLength(0);
  });

  it("rejects a malformed assessment date before any role check", async () => {
    const { authorizeAcademicAssessmentAction } = await load();
    await expectCode(
      authorizeAcademicAssessmentAction({ action: "CREATE", scope, onDate: "05-10-2026" }),
      "VALIDATION_ERROR",
    );
  });
});

describe("assessment dates", () => {
  it("reads the institution-local date of a stored start", async () => {
    const { assessmentDateForStoredStart } = await load();
    await expect(assessmentDateForStoredStart(INST_A, "2026-10-04T19:00:00.000Z")).resolves.toBe("2026-10-05");
  });

  it("fails closed when the institution timezone is missing", async () => {
    state.timezone = null;
    const { resolveAssessmentTimeZone } = await load();
    await expectCode(resolveAssessmentTimeZone(INST_A), "VALIDATION_ERROR");
  });
});
