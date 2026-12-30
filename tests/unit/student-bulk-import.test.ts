import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { enrolmentInputSchema } from "@/lib/validation/academic-mapping";
import { InMemorySupabase, type Row } from "../helpers/in-memory-supabase";

/**
 * Runs the real student creation, Auth provisioning and import engine against an in-memory
 * database. The provisioning step is deliberately not mocked: the original defect sat
 * between those layers and earlier mocks hid it.
 */
const INST = "11111111-1111-4111-8111-111111111111";
const OTHER_INST = "99999999-9999-4999-8999-999999999999";
const MUST = "22222222-2222-4222-8222-222222222222";
const ALU = "33333333-3333-4333-8333-333333333333";
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ALPHA = "44444444-4444-4444-8444-444444444444";
const BETA = "55555555-5555-4555-8555-555555555555";
const JOB_CREATED = "2026-12-30T07:27:28.000Z";

const state = vi.hoisted(() => ({
  db: null as unknown,
  campus: "",
  authorized: true,
  audit: [] as Array<Record<string, unknown>>,
  blockedPlacements: new Set<string>(),
  singlePlacements: 0,
  batchPlacements: 0,
  facultyCreated: 0,
}));
const db = () => state.db as InMemorySupabase;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/lib/env/server", () => ({ isServiceRoleConfigured: () => true }));
vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => state.db }));
vi.mock("@/server/db/authenticated-client", () => ({ createAuthenticatedServerClient: async () => state.db }));
vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: async (entry: Record<string, unknown>) => void state.audit.push(entry),
}));
vi.mock("@/server/authz/require-user", () => {
  const session = async () => {
    if (!state.authorized) throw new AppError("FORBIDDEN", "Academic administrator access is required.");
    return {
      roles: ["MODULE_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
      user: { id: ADMIN, institution_id: INST, status: "ACTIVE" },
    };
  };
  return { requireAcademicAdmin: session, requireActiveUser: session };
});
vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId: async () => state.campus,
  resolveActorCampusIdForSession: async () => state.campus,
  loadSuperAdminCampusView: async () => null,
}));
vi.mock("@/server/services/academic-masters/campus-visibility", async (original) => ({
  ...(await original<object>()),
  loadCampusHiddenAcademicSetupIds: async () => ({
    PROGRAMME: [],
    ACADEMIC_YEAR: [],
    SEMESTER: [],
    SPECIALIZATION: [],
  }),
}));
vi.mock("@/server/services/faculty-management/faculty", () => ({
  createFaculty: async () => {
    state.facultyCreated += 1;
    return { id: "faculty" };
  },
}));
vi.mock("@/server/services/academic-mapping/enrolments", () => {
  // The real service validates first; a missing field here blocked every placement once.
  const check = (rawInput: unknown) => {
    const input = enrolmentInputSchema.parse(rawInput);
    const blocked = state.blockedPlacements.has(
      String(db().table("student_profiles").find((row) => row.id === input.studentProfileId)?.register_number),
    );
    if (blocked) throw new AppError("VALIDATION_ERROR", "Section is full.");
    const active = db().table("student_academic_enrolments").some(
      (row) => row.student_profile_id === input.studentProfileId && row.status === "ACTIVE",
    );
    if (active) throw new AppError("CONFLICT", "The student already has an active enrolment.");
    return input;
  };
  const save = (input: ReturnType<typeof check>) =>
    db().table("student_academic_enrolments").push({
      student_profile_id: input.studentProfileId,
      section_id: input.sectionId,
      effective_from: input.effectiveFrom,
      status: "ACTIVE",
    });
  return {
    createInitialEnrolment: async (input: unknown) => {
      state.singlePlacements += 1;
      save(check(input));
    },
    createInitialEnrolmentsBatch: async (_session: unknown, inputs: unknown[]) => {
      state.batchPlacements += 1;
      inputs.map(check).forEach(save);
    },
  };
});

import { confirmImportJob, processImportJob, retryImportJob } from "@/server/services/imports/confirm";
import { exportImportErrors } from "@/server/services/imports/export-errors";
import { listImportJobRows } from "@/server/services/imports/job-rows";
import { createImportPreview, getImportJob } from "@/server/services/imports/jobs";
import {
  countCampusStudentsDetailed,
  invalidateCampusStudentCountCache,
} from "@/server/services/people/campus-scoped-counts";
import { listStudents } from "@/server/services/student-management/students";

const email = (n: number) => `student${n}@example.test`;
const register = (n: number) => `MUST26-TEMP-${String(n).padStart(4, "0")}`;

function mapping(section = ALPHA) {
  return {
    programmeId: "66666666-6666-4666-8666-666666666666",
    batchId: "77777777-7777-4777-8777-777777777777",
    semesterId: "88888888-8888-4888-8888-888888888888",
    sectionId: section,
  };
}

/** Audit trail of the first, defective run of a job: 07:31:57 to 07:33:28. */
function seedEarlierRun(jobId: string) {
  for (const [action, created_at] of [
    ["IMPORT_CREATED", "2026-12-30T07:27:28.900Z"],
    ["IMPORT_CONFIRMED", "2026-12-30T07:31:57.200Z"],
    ["IMPORT_COMPLETED", "2026-12-30T07:33:28.300Z"],
  ]) {
    db().table("audit_logs").push({ institution_id: INST, entity_type: "IMPORT_JOB", entity_id: jobId, action, created_at });
  }
  return jobId;
}

function seedJob(count: number, options: { status?: string; rowStatus?: string; type?: string } = {}) {
  const id = db().uuid();
  const rowStatus = options.rowStatus ?? "VALID";
  db().table("import_jobs").push({
    id,
    institution_id: INST,
    type: options.type ?? "STUDENT",
    status: options.status ?? "PREVIEWED",
    source_filename: "students.xlsx",
    total_rows: count,
    valid_rows: count,
    invalid_rows: 0,
    imported_rows: 0,
    skipped_rows: rowStatus === "SKIPPED_DUPLICATE" ? count : 0,
    failed_rows: 0,
    created_at: JOB_CREATED,
  });
  for (let n = 1; n <= count; n += 1) {
    db().table("import_job_rows").push({
      id: db().uuid(),
      job_id: id,
      row_number: n + 1,
      status: rowStatus,
      errors: [],
      raw_payload: {},
      normalized_payload: {
        identity: {
          registerNumber: register(n),
          fullName: `Student ${n}`,
          officialEmail: email(n),
          mobile: null,
          status: "ACTIVE",
        },
        pendingAcademicMapping: mapping(n % 2 ? ALPHA : BETA),
        campusId: MUST,
      },
    });
  }
  return id;
}

const jobRows = (jobId: string) => db().table("import_job_rows").filter((row) => row.job_id === jobId);
const jobOf = (jobId: string) => db().table("import_jobs").find((job) => job.id === jobId)!;
const rowFor = (jobId: string, n: number) => jobRows(jobId).find((row) => row.row_number === n + 1)!;

/** Auth and app user left behind by the defective importer: no role, no profile, no stamp. */
function seedAbandonedAccount(n: number, overrides: Row = {}) {
  const id = db().uuid();
  db().authUsers.push({
    id,
    email: email(n),
    created_at: "2026-12-30T07:32:10.000Z",
    app_metadata: { provider: "email" },
    user_metadata: { full_name: `Student ${n}` },
    ...overrides,
  });
  db().table("users").push({ id, email: email(n), institution_id: INST, status: "ACTIVE", data_class: "UNKNOWN" });
  return id;
}

async function drain(jobId: string) {
  for (let i = 0; i < 200; i += 1) {
    const progress = await processImportJob(jobId);
    if (progress.status !== "IMPORTING") return progress;
  }
  throw new Error("Import did not finish.");
}

async function importAll(jobId: string) {
  await confirmImportJob(jobId);
  return drain(jobId);
}

beforeEach(() => {
  const next = new InMemorySupabase();
  next.newUserDefaults = { institution_id: INST, data_class: "UNKNOWN" };
  next.tables = {
    users: [{ id: ADMIN, email: "admin@example.test", institution_id: INST, status: "ACTIVE", data_class: "REAL" }],
    roles: [
      { id: "role-student", code: "STUDENT" },
      { id: "role-faculty", code: "FACULTY" },
    ],
    campuses: [
      { id: MUST, institution_id: INST, status: "ACTIVE", code: "MUST", name: "Malaysian" },
      { id: ALU, institution_id: INST, status: "ACTIVE", code: "ALU", name: "Alagappa" },
    ],
    sections: [
      { id: ALPHA, campus_id: MUST },
      { id: BETA, campus_id: MUST },
    ],
  };
  state.db = next;
  state.campus = MUST;
  state.authorized = true;
  state.audit = [];
  state.blockedPlacements.clear();
  state.singlePlacements = 0;
  state.batchPlacements = 0;
  state.facultyCreated = 0;
  invalidateCampusStudentCountCache();
});

describe("account conflicts", () => {
  it("imports a brand-new student through real Auth provisioning", async () => {
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ status: "COMPLETED", imported: 1, skipped: 0, failed: 0 });
    const [profile] = db().table("student_profiles");
    expect(profile).toMatchObject({ register_number: register(1), current_campus_id: MUST, status: "ACTIVE" });
    expect(db().table("user_roles")).toEqual([
      expect.objectContaining({ user_id: profile!.user_id, role_id: "role-student", status: "ACTIVE" }),
    ]);
    expect(db().table("student_academic_enrolments")).toEqual([
      expect.objectContaining({ section_id: ALPHA, effective_from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }),
    ]);
  });

  it("finishes accounts an earlier import created and abandoned, without creating new ones", async () => {
    // Same shape as the Production job: 134 unstamped, unused, role-less accounts.
    const ids = Array.from({ length: 134 }, (_, index) => seedAbandonedAccount(index + 1));
    const jobId = seedEarlierRun(seedJob(134, { status: "COMPLETED", rowStatus: "SKIPPED_DUPLICATE" }));
    for (const row of jobRows(jobId)) delete (row.normalized_payload as Row).campusId;
    await retryImportJob(jobId);
    expect(await drain(jobId)).toMatchObject({ status: "COMPLETED", imported: 134, skipped: 0, failed: 0 });
    expect(db().authCreateCalls).toBe(0);
    expect(db().authUsers).toHaveLength(134);
    const profiles = db().table("student_profiles");
    expect(profiles.map((row) => row.user_id).sort()).toEqual([...ids].sort());
    expect(profiles.every((row) => row.current_campus_id === MUST)).toBe(true);
    expect(db().table("user_roles").filter((row) => row.role_id === "role-student" && row.status === "ACTIVE")).toHaveLength(134);
    const sections = db().table("student_academic_enrolments").map((row) => row.section_id);
    expect([ALPHA, BETA].map((id) => sections.filter((value) => value === id).length)).toEqual([67, 67]);
  });

  it("does not accept a file that was only previewed as proof of who created an account", async () => {
    seedAbandonedAccount(1);
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ status: "FAILED", imported: 0, skipped: 1 });
    expect(db().table("student_profiles")).toHaveLength(0);
  });

  it("blocks recovery when the import history cannot be read", async () => {
    seedAbandonedAccount(1);
    const jobId = seedEarlierRun(seedJob(1));
    db().tableErrors.audit_logs = "57014";
    expect(await importAll(jobId)).toMatchObject({ imported: 0, skipped: 1 });
    expect(db().table("student_profiles")).toHaveLength(0);
  });

  it.each([
    ["signed in", { last_sign_in_at: "2026-12-30T08:00:00.000Z" }],
    ["confirmed", { email_confirmed_at: "2026-12-30T08:00:00.000Z" }],
    ["invited", { invited_at: "2026-12-30T08:00:00.000Z" }],
    ["older than the import", { created_at: "2026-01-01T00:00:00.000Z" }],
    ["created between upload and confirm", { created_at: "2026-12-30T07:30:00.000Z" }],
    ["created after the import finished", { created_at: "2026-12-30T07:40:00.000Z" }],
    ["different name", { user_metadata: { full_name: "Someone Else" } }],
    ["stamped by another workflow", { app_metadata: { issm_provisioning_source: "OTHER" } }],
  ])("keeps an unrelated existing account blocked: %s", async (_label, overrides) => {
    const id = seedAbandonedAccount(1, overrides);
    const before = structuredClone(db().table("users").find((row) => row.id === id));
    const jobId = seedEarlierRun(seedJob(1));
    expect(await importAll(jobId)).toMatchObject({ status: "FAILED", imported: 0, skipped: 1 });
    expect(String((rowFor(jobId, 1).errors as string[])[0])).toMatch(/administrator must confirm who owns/i);
    expect(db().table("student_profiles")).toHaveLength(0);
    expect(db().table("user_roles")).toHaveLength(0);
    expect(db().table("users").find((row) => row.id === id)).toEqual(before);
  });

  it("never converts a faculty account, and leaves it untouched", async () => {
    const id = seedAbandonedAccount(1);
    db().table("faculty_profiles").push({ id: "f1", user_id: id });
    db().table("user_roles").push({ user_id: id, role_id: "role-faculty", status: "ACTIVE" });
    const before = structuredClone([db().authUsers, db().table("users"), db().table("user_roles"), db().table("faculty_profiles")]);
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ status: "FAILED", skipped: 1 });
    expect(String((rowFor(jobId, 1).errors as string[])[0])).toMatch(/staff account/i);
    expect([db().authUsers, db().table("users"), db().table("user_roles"), db().table("faculty_profiles")]).toEqual(before);
  });

  it("blocks an email owned by another institution", async () => {
    const id = seedAbandonedAccount(1);
    db().table("users").find((row) => row.id === id)!.institution_id = OTHER_INST;
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ skipped: 1 });
    expect(String((rowFor(jobId, 1).errors as string[])[0])).toMatch(/another institution/i);
  });

  it("keeps TEST accounts out of reach of a REAL administrator", async () => {
    const id = seedAbandonedAccount(1);
    db().table("users").find((row) => row.id === id)!.data_class = "TEST";
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ status: "FAILED", imported: 0, skipped: 1 });
    expect(String((rowFor(jobId, 1).errors as string[])[0])).toMatch(/data scope/i);
  });

  it("treats an underscore in an email literally", async () => {
    const jobId = seedJob(1);
    (rowFor(jobId, 1).normalized_payload as { identity: Row }).identity.officialEmail = "a_b@example.test";
    db().table("users").push({ id: "other", email: "axb@example.test", institution_id: INST, status: "ACTIVE" });
    expect(await importAll(jobId)).toMatchObject({ status: "COMPLETED", imported: 1 });
  });

  it("reports a register number that already belongs to someone else", async () => {
    db().table("student_profiles").push({
      id: "p1", institution_id: INST, user_id: "u1", register_number: register(1),
      official_email: "someone@example.test", current_campus_id: MUST, status: "ACTIVE", created_at: JOB_CREATED,
    });
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ status: "FAILED", skipped: 1 });
    expect(db().table("student_profiles")).toHaveLength(1);
  });
});

describe("job processing", () => {
  it("accepts a job without creating accounts, then imports 134 rows with bounded concurrency", async () => {
    const jobId = seedJob(134);
    expect(await confirmImportJob(jobId)).toMatchObject({ status: "IMPORTING", processed: 0, remaining: 134 });
    expect(db().authCreateCalls).toBe(0);
    expect(await drain(jobId)).toMatchObject({ status: "COMPLETED", imported: 134, remaining: 0 });
    expect(db().authCreateCalls).toBe(134);
    expect(db().authCreatePeak).toBeGreaterThan(1);
    expect(db().authCreatePeak).toBeLessThanOrEqual(5);
    const sections = db().table("student_academic_enrolments").map((row) => row.section_id);
    expect(sections.filter((id) => id === ALPHA)).toHaveLength(67);
    expect(sections.filter((id) => id === BETA)).toHaveLength(67);
    expect(state.batchPlacements).toBeLessThan(20);
    expect(state.singlePlacements).toBe(0);
  });

  it("isolates one rejected placement without affecting its classmates", async () => {
    state.blockedPlacements.add(register(3));
    const jobId = seedJob(10);
    expect(await importAll(jobId)).toMatchObject({ status: "COMPLETED", imported: 9, failed: 1 });
    expect(rowFor(jobId, 3)).toMatchObject({ status: "FAILED", errors: [expect.stringMatching(/Section is full/)] });
    expect(db().table("student_academic_enrolments")).toHaveLength(9);
  });

  it("handles each of 134 rows independently and reports a mixed outcome truthfully", async () => {
    for (const n of [5, 50, 100]) seedAbandonedAccount(n, { last_sign_in_at: "2026-12-30T08:00:00.000Z" });
    db().onAuthCreate = (address) => (address === email(7) ? { code: "validation_failed", status: 400 } : null);
    const jobId = seedJob(134);
    expect(await importAll(jobId)).toMatchObject({ status: "COMPLETED", imported: 130, skipped: 3, failed: 1 });
    expect(state.audit.at(-1)).toMatchObject({
      action: "IMPORT_COMPLETED_WITH_ERRORS",
      actorRole: "MODULE_ADMIN",
      after: { imported: 130, skipped: 3, failed: 1 },
    });
  });

  it("retries a rate-limited Auth request with backoff", async () => {
    let rejected = 0;
    db().onAuthCreate = () => (rejected++ < 1 ? { code: "over_request_rate_limit", status: 429 } : null);
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ status: "COMPLETED", imported: 1 });
    expect(db().authCreateCalls).toBe(2);
  });

  it("is idempotent: confirming or retrying never imports a student twice", async () => {
    const jobId = seedJob(3);
    await importAll(jobId);
    expect(await confirmImportJob(jobId)).toMatchObject({ status: "COMPLETED", imported: 3 });
    await expect(retryImportJob(jobId)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await processImportJob(jobId)).toMatchObject({ status: "COMPLETED", imported: 3 });
    expect(db().table("student_profiles")).toHaveLength(3);
  });

  it("retry leaves imported rows alone and keeps genuine conflicts blocked", async () => {
    const blocked = seedAbandonedAccount(2, { last_sign_in_at: "2026-12-30T08:00:00.000Z" });
    const jobId = seedJob(3);
    expect(await importAll(jobId)).toMatchObject({ imported: 2, skipped: 1 });
    expect(await retryImportJob(jobId)).toMatchObject({ status: "IMPORTING", imported: 2, remaining: 1 });
    expect(await drain(jobId)).toMatchObject({ imported: 2, skipped: 1 });
    expect(db().table("student_profiles")).toHaveLength(2);
    expect(db().table("student_profiles").some((row) => row.user_id === blocked)).toBe(false);
  });

  it("finishes the placement of a student whose first attempt stopped halfway", async () => {
    state.blockedPlacements.add(register(1));
    const jobId = seedJob(1);
    expect(await importAll(jobId)).toMatchObject({ status: "FAILED", failed: 1 });
    expect(String((rowFor(jobId, 1).errors as string[])[0])).toMatch(/created but the class placement was not. Section is full/i);
    state.blockedPlacements.clear();
    await retryImportJob(jobId);
    expect(await drain(jobId)).toMatchObject({ status: "COMPLETED", imported: 1 });
    expect(db().table("student_profiles")).toHaveLength(1);
    expect(db().table("student_academic_enrolments")).toHaveLength(1);
  });

  it("lets only one worker process a job at a time", async () => {
    const jobId = seedJob(20);
    await confirmImportJob(jobId);
    const results = await Promise.all([processImportJob(jobId), processImportJob(jobId)]);
    expect(results.filter((result) => result.busy)).toHaveLength(1);
    await drain(jobId);
    expect(db().table("student_profiles")).toHaveLength(20);
    expect(db().leases.size).toBe(0);
  });

  it("never stores COMPLETED when nothing was imported", async () => {
    for (const n of [1, 2]) seedAbandonedAccount(n, { last_sign_in_at: "2026-12-30T08:00:00.000Z" });
    const jobId = seedJob(2);
    await importAll(jobId);
    expect(jobOf(jobId)).toMatchObject({ status: "FAILED", imported_rows: 0, skipped_rows: 2 });
    expect(state.audit.at(-1)).toMatchObject({ action: "IMPORT_FAILED" });
  });

  it("blocks a dual-campus administrator who switched campus after preview", async () => {
    const jobId = seedJob(2);
    state.campus = ALU;
    await expect(confirmImportJob(jobId)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(db().authCreateCalls).toBe(0);
    state.campus = MUST;
    await confirmImportJob(jobId);
    state.campus = ALU;
    await expect(processImportJob(jobId)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(db().table("student_profiles")).toHaveLength(0);
  });

  it("requires an academic administrator and hides other institutions' jobs", async () => {
    const jobId = seedJob(1);
    jobOf(jobId).institution_id = OTHER_INST;
    await expect(confirmImportJob(jobId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(listImportJobRows(jobId, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    state.authorized = false;
    await expect(processImportJob(jobId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(retryImportJob(jobId)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("asks for review of mistyped emails and never changes them", async () => {
    const jobId = seedJob(1);
    (rowFor(jobId, 1).normalized_payload as { identity: Row }).identity.officialEmail = "asha@gamil.com";
    expect((await getImportJob(jobId)).flaggedEmails).toEqual([
      expect.objectContaining({ rowNumber: 2, email: "asha@gamil.com" }),
    ]);
    await expect(confirmImportJob(jobId)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await confirmImportJob(jobId, { acknowledgeEmailWarnings: true });
    await drain(jobId);
    expect(db().table("student_profiles")[0]).toMatchObject({ official_email: "asha@gamil.com" });
  });

  it("imports faculty jobs through the faculty service only", async () => {
    const jobId = seedJob(2, { type: "FACULTY" });
    expect(await importAll(jobId)).toMatchObject({ status: "COMPLETED", imported: 2 });
    expect(state.facultyCreated).toBe(2);
    expect(db().table("student_profiles")).toHaveLength(0);
  });
});

describe("preview", () => {
  const csv = (lines: string[]) =>
    new File([["register_number,full_name,official_email", ...lines].join("\n")], "students.csv", { type: "text/csv" });

  it("keeps source row numbers across blank lines and flags duplicates within the file", async () => {
    const { job } = await createImportPreview(
      "STUDENT",
      csv(["R1,Asha,a@example.test", "", "R2,Bala,b@example.test", "R3,Asha,a@example.test", "R1,Chitra,c@example.test"]),
    );
    expect(jobRows(job.id).map((row) => [row.row_number, row.status])).toEqual([
      [2, "VALID"],
      [4, "VALID"],
      [5, "INVALID"],
      [6, "INVALID"],
    ]);
    expect(job).toMatchObject({ total_rows: 4, valid_rows: 2, invalid_rows: 2 });
  });

  it("shows staff collisions as conflicts before anything is imported", async () => {
    const id = seedAbandonedAccount(1);
    db().table("faculty_profiles").push({ id: "f1", user_id: id });
    const { job } = await createImportPreview("STUDENT", csv([`R1,Asha,${email(1)}`, "R2,Bala,b@example.test"]));
    expect(job).toMatchObject({ valid_rows: 1, invalid_rows: 0, skipped_rows: 1 });
    const conflicts = await listImportJobRows(job.id, { filter: "CONFLICT" });
    expect(conflicts.rows[0]).toMatchObject({ rowNumber: 2, errors: [expect.stringMatching(/staff account/i)] });
    expect(await importAll(job.id)).toMatchObject({ imported: 1, skipped: 1 });
  });

  it("reports an Academic Setup outage instead of marking every row invalid", async () => {
    db().tableErrors.sections = "42703";
    const file = new File(
      ["register_number,full_name,official_email,programme,batch,semester,section\nR1,Asha,a@example.test,MBA,B,S,A"],
      "students.csv",
      { type: "text/csv" },
    );
    await expect(createImportPreview("STUDENT", file)).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(db().table("import_jobs")).toHaveLength(0);
  });

  it("makes all 134 rows reachable at every page size", async () => {
    const jobId = seedJob(134);
    expect((await getImportJob(jobId)).firstPage).toMatchObject({ total: 134, pageSize: 25 });
    for (const pageSize of [25, 50, 100]) {
      const seen = new Set<number>();
      for (let page = 1; page <= Math.ceil(134 / pageSize); page += 1) {
        const result = await listImportJobRows(jobId, { page, pageSize });
        expect(result.total).toBe(134);
        result.rows.forEach((row) => seen.add(row.rowNumber));
      }
      expect(seen.size).toBe(134);
    }
    expect((await listImportJobRows(jobId, { pageSize: "ALL" })).rows).toHaveLength(134);
    expect(await listImportJobRows(jobId, { page: 99 })).toMatchObject({ rows: [], total: 0 });
  });

  it("returns every row beyond the 1,000-row response cap, in rows and in reports", async () => {
    const jobId = seedJob(2500, { status: "FAILED", rowStatus: "FAILED" });
    const all = await listImportJobRows(jobId, { pageSize: "ALL" });
    expect(all.rows).toHaveLength(2500);
    expect(all.rows.at(-1)!.rowNumber).toBe(2501);
    const report = await exportImportErrors(jobId, "csv");
    expect(String(report.body).trim().split("\n")).toHaveLength(2501);
  });

  it("searches by name, register number and email, and filters by status", async () => {
    const jobId = seedJob(134);
    rowFor(jobId, 10).status = "INVALID";
    rowFor(jobId, 10).normalized_payload = { identity: {} };
    rowFor(jobId, 10).raw_payload = { student_name: "Raw Only", official_email: "bad" };
    expect((await listImportJobRows(jobId, { search: "0134" })).rows.map((row) => row.name)).toEqual(["Student 134"]);
    expect((await listImportJobRows(jobId, { search: "STUDENT99@" })).total).toBe(1);
    expect((await listImportJobRows(jobId, { search: "raw only" })).rows[0]).toMatchObject({ name: "Raw Only", email: "bad" });
    expect((await listImportJobRows(jobId, { search: '100%"_,)' })).total).toBe(0);
    expect((await listImportJobRows(jobId, { filter: "INVALID" })).total).toBe(1);
    expect((await listImportJobRows(jobId, { filter: "VALID" })).total).toBe(133);
  });

  it("exports the reasons as an Excel workbook with source row numbers", async () => {
    const jobId = seedJob(2, { status: "FAILED", rowStatus: "SKIPPED_DUPLICATE" });
    rowFor(jobId, 1).errors = ["=Reason"];
    const { filename, body } = await exportImportErrors(jobId, "xlsx");
    expect(filename).toMatch(/\.xlsx$/);
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(body as ArrayBuffer);
    const sheet = workbook.worksheets[0]!;
    expect(sheet.rowCount).toBe(3);
    expect(sheet.getRow(2).getCell(1).value).toBe(2);
    expect(sheet.getRow(2).getCell(6).value).toBe("=Reason");
  });
});

describe("students directory", () => {
  it("counts imported students under their own campus only, even without the count RPC", async () => {
    db().missingRpcs.add("campus_active_student_count");
    const count = (campusId: string) =>
      countCampusStudentsDetailed(db() as never, {
        actorUserId: ADMIN,
        institutionId: INST,
        campusId,
        status: "ACTIVE",
        searchEq: null,
      } as never);
    expect(await count(MUST)).toMatchObject({ total: 0, complete: true });
    await importAll(seedJob(30));
    // Processing cleared the cached zero, so no reload or new login is needed.
    expect(await count(MUST)).toMatchObject({ total: 30, complete: true });
    expect(await count(ALU)).toMatchObject({ total: 0, complete: true });
  });

  it("lists, searches and pages Malaysian students with correct totals, and none under Alagappa", async () => {
    const list = (query: Partial<{ page: number; search: string; status: "ACTIVE" | "ALL" }> = {}) =>
      listStudents({ page: 1, pageSize: 25, search: "", status: "ACTIVE", ...query });
    await importAll(seedJob(30));
    db().table("student_profiles")[0]!.status = "INACTIVE";

    const first = await list();
    expect(first).toMatchObject({ total: 29, summary: { total: 30, active: 29 } });
    expect(first.items[0]).toMatchObject({
      register_number: expect.stringMatching(/^MUST26-TEMP-/),
      full_name: expect.stringMatching(/^Student /),
      official_email: expect.stringMatching(/@example\.test$/),
      status: "ACTIVE",
    });
    const second = await list({ page: 2, status: "ALL" });
    expect(second.items).toHaveLength(5);
    expect(second.total).toBe(30);
    expect(await list({ search: register(7) })).toMatchObject({ total: 1, summary: { total: 30, active: 29 } });

    state.campus = ALU;
    expect(await list({ status: "ALL" })).toMatchObject({ items: [], total: 0, summary: { total: 0, active: 0 } });
    expect(await list({ search: register(7) })).toMatchObject({ items: [], total: 0 });
  });
});
