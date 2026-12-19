import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const requireAcademicAdmin = vi.hoisted(() => vi.fn());
const assertCanManagePeople = vi.hoisted(() => vi.fn());
const createStudent = vi.hoisted(() => vi.fn());
const createFaculty = vi.hoisted(() => vi.fn());
const writeAuditLog = vi.hoisted(() => vi.fn());
const supabaseRef = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/authz/require-user", () => ({
  requireAcademicAdmin,
}));
vi.mock("@/server/authz/people", () => ({
  assertCanManagePeople,
}));
vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog,
}));
vi.mock("@/server/services/student-management/students", () => ({
  createStudent,
}));
vi.mock("@/server/services/faculty-management/faculty", () => ({
  createFaculty,
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => supabaseRef.current,
}));

import { confirmImportJob } from "@/server/services/imports/confirm";

function read(relPath: string) {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

function createMockSupabase(options: {
  job: Record<string, unknown>;
  validRows: Array<{ id: string; status: string; normalized_payload: { identity: Record<string, unknown> } }>;
  counts: { IMPORTED: number; SKIPPED_DUPLICATE: number; FAILED: number; VALID: number };
}) {
  const rowUpdates: Array<{ payload: Record<string, unknown>; filters: Record<string, unknown> }> = [];
  const jobUpdates: Array<Record<string, unknown>> = [];

  const client = {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let selectOpts: { count?: string; head?: boolean } | undefined;
      let updatePayload: Record<string, unknown> | null = null;
      let limitCount: number | null = null;

      const builder: Record<string, unknown> = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          selectOpts = opts;
          return builder;
        },
        update(payload: Record<string, unknown>) {
          updatePayload = payload;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters[col] = val;
          return builder;
        },
        order() {
          return builder;
        },
        limit(n: number) {
          limitCount = n;
          return builder;
        },
        maybeSingle: async () => ({
          data: table === "import_jobs" ? options.job : null,
          error: null,
        }),
        single: async () => {
          if (table === "import_jobs" && updatePayload) {
            jobUpdates.push(updatePayload);
          }
          return {
            data: { ...options.job, ...(jobUpdates[jobUpdates.length - 1] ?? {}) },
            error: null,
          };
        },
        then(onFulfilled: (value: unknown) => unknown) {
          if (table === "import_jobs" && updatePayload) {
            jobUpdates.push(updatePayload);
            return Promise.resolve({ data: null, error: null }).then(onFulfilled);
          }
          if (table === "import_job_rows" && updatePayload) {
            rowUpdates.push({ payload: updatePayload, filters: { ...filters } });
            return Promise.resolve({ data: null, error: null }).then(onFulfilled);
          }
          if (table === "import_job_rows" && selectOpts?.head && selectOpts.count === "exact") {
            const st = String(filters.status ?? "") as keyof typeof options.counts;
            return Promise.resolve({ count: options.counts[st] ?? 0, error: null }).then(onFulfilled);
          }
          if (table === "import_job_rows") {
            const slice = limitCount ? options.validRows.slice(0, limitCount) : options.validRows;
            return Promise.resolve({ data: slice, error: null }).then(onFulfilled);
          }
          return Promise.resolve({ data: [], error: null }).then(onFulfilled);
        },
      };
      return builder;
    },
  };

  return { client, rowUpdates, jobUpdates };
}

describe("Academics soft pagination & import safety contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAcademicAdmin.mockResolvedValue({
      user: { id: "admin-1", institution_id: "inst-1" },
      roles: ["MODULE_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
    });
    assertCanManagePeople.mockImplementation(() => undefined);
    writeAuditLog.mockResolvedValue(undefined);
  });

  it("wires soft JSON endpoints with strict role authorization and zero remount navigation", () => {
    const assessmentsApi = read("src/app/api/academics/assessments/page/route.ts");
    expect(assessmentsApi).toContain('requireAcademicRole(["FACULTY"])');
    expect(assessmentsApi).toContain('requireAcademicRole(["FACULTY_COORDINATOR"])');
    expect(assessmentsApi).toContain("loadFacultyAssessmentListPage");
    expect(assessmentsApi).toContain("body.search");
    expect(assessmentsApi).toContain("body.assessmentType");

    const assessmentCenter = read("src/components/academic-assessments/academic-assessment-center-workspace.tsx");
    expect(assessmentCenter).toContain("onSoftApply={softApplyFilters}");
    expect(assessmentCenter).toContain("AbortController");
    expect(assessmentCenter).toContain("deskAuthKey");

    const assessmentReportsApi = read("src/app/api/academics/assessments/reports/page/route.ts");
    expect(assessmentReportsApi).toContain("loadAssessmentReportsPage");
    expect(assessmentReportsApi).toContain("loadFacultyAssessmentReportsPage");
    const assessmentReportsWs = read("src/components/academic-assessments/assessment-reports-workspace.tsx");
    expect(assessmentReportsWs).toContain("/api/academics/assessments/reports/page");
    expect(assessmentReportsWs).toContain("softReplaceUrl");

    const marksReportsApi = read("src/app/api/academics/marks/reports/page/route.ts");
    expect(marksReportsApi).toContain("loadMarksReportsPage");
    const marksReportsWs = read("src/components/academic-marks/marks-reports-workspace.tsx");
    expect(marksReportsWs).toContain("/api/academics/marks/reports/page");
    expect(marksReportsWs).toContain("softReplaceUrl");
    expect(marksReportsWs).toContain("SoftDeskPageCache");

    const importHistoryApi = read("src/app/api/academics/admin/imports/history/page/route.ts");
    expect(importHistoryApi).toContain("listImportJobs");
    expect(importHistoryApi).toContain("assertCanManagePeople");
    const importWs = read("src/components/people/import-workspace.tsx");
    expect(importWs).toContain("/api/academics/admin/imports/history/page");
    expect(importWs).toContain("clearAllSoftDeskCaches");
    expect(importWs).toContain("confirmInFlightRef");

    const peopleWs = read("src/components/people/people-workspace.tsx");
    expect(peopleWs).toContain("hydratedSnapRef");
    expect(peopleWs).toContain("cache.set(initialKey");
    expect(peopleWs).not.toMatch(/if\s*\(\s*filtersChanged\s*\)\s*\{[^}]*pageCacheRef\.current\.clear/);

    const academicWs = read("src/components/academic/academic-workspace.tsx");
    expect(academicWs).toContain("hydratedSnapRef");
    expect(academicWs).toContain("prefetchMasterTab");
    expect(academicWs).toContain("needsDisplayOptionsForTab");
    expect(academicWs).not.toContain("if (filtersChanged) pageCacheRef.current.clear()");

    const subnav = read("src/components/academics/desk/academics-desk-subnav.tsx");
    expect(subnav).toContain("prefetch={false}");
    expect(subnav).toContain("router.prefetch");
    const backLink = read("src/components/academic/academic-back-link.tsx");
    expect(backLink).toContain("prefetch={false}");
    const sidebar = read("src/components/layout/issm-sidebar-nav.tsx");
    expect(sidebar).toContain("prefetch={false}");
    expect(sidebar).toContain("router.prefetch");
  });

  it("enforces bounded multi-batch + 45s budget in confirmImportAction", () => {
    const actionsSrc = read("src/server/actions/imports.ts");
    expect(actionsSrc).toContain("MAX_BATCHES_PER_REQUEST = 10");
    expect(actionsSrc).toContain("TIME_BUDGET_MS = 45_000");
    expect(actionsSrc).toContain("remaining");
  });

  it("returns NOOP for already COMPLETED jobs without calling provisioning", async () => {
    const { client } = createMockSupabase({
      job: { id: "job-done", type: "STUDENT", status: "COMPLETED", institution_id: "inst-1" },
      validRows: [],
      counts: { IMPORTED: 10, SKIPPED_DUPLICATE: 0, FAILED: 0, VALID: 0 },
    });
    supabaseRef.current = client;

    const result = await confirmImportJob("job-done");
    expect(result.remaining).toBe(0);
    expect(createStudent).not.toHaveBeenCalled();
    expect(createFaculty).not.toHaveBeenCalled();
  });

  it("provisions up to 20 rows canonically, handles duplicates safely, and counts >1000 rows accurately", async () => {
    const validRows = Array.from({ length: 20 }, (_, i) => ({
      id: `row-${i + 1}`,
      status: "VALID",
      normalized_payload: { identity: { registerNumber: `REG-${i + 1}` } },
    }));
    createStudent
      .mockResolvedValueOnce({ id: "stu-1" })
      .mockRejectedValueOnce(new AppError("CONFLICT", "Duplicate register number"))
      .mockResolvedValue({ id: "stu-ok" });

    const { client, rowUpdates, jobUpdates } = createMockSupabase({
      job: { id: "job-large", type: "STUDENT", status: "PREVIEWED", institution_id: "inst-1" },
      validRows,
      // >1000 rows verified via exact head counts
      counts: { IMPORTED: 1219, SKIPPED_DUPLICATE: 1, FAILED: 0, VALID: 40 },
    });
    supabaseRef.current = client;

    const result = await confirmImportJob("job-large");
    expect(createStudent).toHaveBeenCalledTimes(20);
    expect(rowUpdates[0]).toEqual({
      payload: { status: "IMPORTED" },
      filters: { id: "row-1", status: "VALID" },
    });
    expect(rowUpdates[1]).toEqual({
      payload: { status: "SKIPPED_DUPLICATE", errors: ["Duplicate register number"] },
      filters: { id: "row-2", status: "VALID" },
    });
    expect(result.remaining).toBe(40);
    expect(jobUpdates[jobUpdates.length - 1]).toEqual({
      status: "IMPORTING",
      imported_rows: 1219,
      skipped_rows: 1,
      failed_rows: 0,
    });
  });

  it("rejects concurrent confirmImportJob calls for the same jobId", async () => {
    let releaseFirst!: () => void;
    createStudent.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = () => resolve({ id: "stu-1" });
        }),
    );
    const { client } = createMockSupabase({
      job: { id: "job-race", type: "STUDENT", status: "IMPORTING", institution_id: "inst-1" },
      validRows: [
        { id: "r1", status: "VALID", normalized_payload: { identity: { registerNumber: "R1" } } },
      ],
      counts: { IMPORTED: 1, SKIPPED_DUPLICATE: 0, FAILED: 0, VALID: 0 },
    });
    supabaseRef.current = client;

    const firstCall = confirmImportJob("job-race");
    // Yield microtasks so firstCall acquires the in-flight lock and awaits createStudent.
    await new Promise((r) => setTimeout(r, 15));
    await expect(confirmImportJob("job-race")).rejects.toMatchObject({
      code: "CONFLICT",
    });

    releaseFirst();
    await expect(firstCall).resolves.toMatchObject({ remaining: 0 });
  });
});
