import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  configured: true,
  profile: null as unknown,
  enrolments: [] as unknown[],
  records: [] as unknown[],
  scopes: [] as unknown[],
  queries: [] as Array<{ table: string; eq: Array<[string, unknown]> }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("@/lib/env/public", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isPublicSupabaseConfigured: () => state.configured,
}));
vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: async () => "Asia/Kolkata",
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    from(table: string) {
      const query = { table, eq: [] as Array<[string, unknown]> };
      state.queries.push(query);
      const result = () => ({
        data: table === "student_profiles" ? state.profile : state.enrolments,
        error: null,
      });
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          query.eq.push([column, value]);
          return builder;
        },
        maybeSingle: async () => result(),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result()).then(resolve, reject),
      };
      return builder;
    },
  }),
}));
vi.mock("@/server/services/academic-assessments/service", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getStudentAssessmentService: () => ({
    listMyAssessments: async (scope: unknown) => {
      state.scopes.push(scope);
      return { persistence: "AVAILABLE", records: state.records };
    },
    getMyAssessment: async (scope: unknown, id: string) => {
      state.scopes.push(scope);
      return {
        persistence: "AVAILABLE",
        record: (state.records as Array<{ id: string }>).find((r) => r.id === id) ?? null,
      };
    },
  }),
}));

import {
  StudentAssessmentDetailView,
  StudentAssessmentListView,
} from "@/components/academic-assessments/student-assessment-views";
import { studentNavLinks } from "@/components/layout/app-nav-links";
import {
  EMPTY_STUDENT_ASSESSMENT_FILTERS,
  STUDENT_ACCESS_MESSAGES,
  filterStudentAssessments,
  isStudentAssessmentVisible,
  isUpcomingStudentAssessment,
  parseStudentAssessmentFilters,
  resolveStudentAssessmentAccess,
  studentAccessNotice,
  studentAssessmentDayLabel,
  studentAssessmentListHref,
  studentSubjectOptions,
  summarizeStudentAssessments,
  toStudentAssessmentDetail,
  toStudentAssessmentItem,
  type StudentAccessProfile,
  type StudentAssessmentAccess,
  type StudentAssessmentFilters,
  type StudentAssessmentListItem,
  type StudentAssessmentRecord,
  type StudentEnrolmentRow,
} from "@/lib/academic/assessment-student";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import type { SessionUser } from "@/server/authz/require-user";
import {
  loadStudentAssessmentDetailPage,
  loadStudentAssessmentListPage,
} from "@/server/services/academic-assessments/student-workspace";
import type { AcademicAssessmentStatus } from "@/types/academic-assessments";

const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);
const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8");
const visibleText = (html: string) => html.replace(/<[^>]+>/g, " ");
const actionKeys = (html: string) => [...html.matchAll(/data-action="([A-Z_]+)"/g)].map((m) => m[1]);
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const MARKS_RESULT_RE = /\b(score|scores|grade|grades|GPA|CGPA|rank|percentage|result|results|pass|fail|marks obtained)\b/i;

const TZ = "Asia/Kolkata";
/** 2026-10-05 10:30 in Asia/Kolkata. */
const NOW = "2026-10-05T05:00:00.000Z";
const INSTITUTION = "00000000-0000-4000-8000-000000000001";
const OTHER_INSTITUTION = "00000000-0000-4000-8000-000000000002";
const USER_ID = "00000000-0000-4000-8000-0000000000a1";

const ID = {
  programme: "10000000-0000-4000-8000-000000000001",
  otherProgramme: "10000000-0000-4000-8000-000000000011",
  batch: "10000000-0000-4000-8000-000000000002",
  otherBatch: "10000000-0000-4000-8000-000000000012",
  semester: "10000000-0000-4000-8000-000000000003",
  otherSemester: "10000000-0000-4000-8000-000000000013",
  sectionA: "10000000-0000-4000-8000-00000000000a",
  sectionB: "10000000-0000-4000-8000-00000000000b",
  subjectCs: "10000000-0000-4000-8000-0000000000c1",
  subjectMa: "10000000-0000-4000-8000-0000000000c2",
};

const PROFILE: StudentAccessProfile = {
  id: "00000000-0000-4000-8000-0000000000b1",
  institution_id: INSTITUTION,
  status: "ACTIVE",
};

function enrolmentRow(overrides: Partial<StudentEnrolmentRow> = {}): StudentEnrolmentRow {
  return {
    id: "40000000-0000-4000-8000-000000000001",
    institution_id: INSTITUTION,
    student_profile_id: PROFILE.id,
    programme_id: ID.programme,
    batch_id: ID.batch,
    semester_id: ID.semester,
    section_id: ID.sectionA,
    status: "ACTIVE",
    programmes: { name: "Computer Applications", code: "BCA" },
    batches: { name: "2025" },
    semesters: { name: "Semester 1" },
    sections: { name: "A" },
    ...overrides,
  };
}

function ready(): Extract<StudentAssessmentAccess, { state: "READY" }> {
  const access = resolveStudentAssessmentAccess(PROFILE, [enrolmentRow()]);
  if (access.state !== "READY") throw new Error("expected READY");
  return access;
}

const READY = ready();

let seq = 0;
function record(overrides: Partial<StudentAssessmentRecord> = {}): StudentAssessmentRecord {
  seq += 1;
  const status = overrides.status ?? "SCHEDULED";
  return {
    id: `20000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    institution_id: INSTITUTION,
    programme_id: ID.programme,
    batch_id: ID.batch,
    semester_id: ID.semester,
    section_id: ID.sectionA,
    subject_id: ID.subjectCs,
    title: `${status} assessment ${seq}`,
    assessment_type: "INTERNAL_TEST",
    status,
    starts_at: "2026-10-06T04:00:00.000Z",
    ends_at: null,
    maximum_marks: 50,
    instructions: null,
    cancellation_reason: null,
    student_visible_at: status === "DRAFT" ? null : "2026-10-01T00:00:00.000Z",
    subjectLabel: "CS101 — Programming",
    programmeLabel: "BCA — Computer Applications",
    batchLabel: "2025",
    semesterLabel: "Semester 1",
    sectionLabel: "A",
    ...overrides,
  };
}

function item(
  status: AcademicAssessmentStatus,
  overrides: Partial<StudentAssessmentRecord> = {},
): StudentAssessmentListItem {
  return toStudentAssessmentItem(record({ status, ...overrides }));
}

function filters(overrides: Partial<StudentAssessmentFilters> = {}): StudentAssessmentFilters {
  return { ...EMPTY_STUDENT_ASSESSMENT_FILTERS, ...overrides };
}

const SESSION = {
  user: { id: USER_ID, institution_id: INSTITUTION, full_name: "Asha Student" },
  roles: ["STUDENT"],
  moduleRoles: [],
} as unknown as SessionUser;

function listViewProps(
  overrides: Partial<Parameters<typeof StudentAssessmentListView>[0]> = {},
): Parameters<typeof StudentAssessmentListView>[0] {
  const visible = [
    item("SCHEDULED", { starts_at: "2026-10-05T08:00:00.000Z", instructions: "Bring a calculator." }),
    item("SCHEDULED", { starts_at: "2026-10-06T04:00:00.000Z", ends_at: "2026-10-06T05:30:00.000Z" }),
    item("COMPLETED", { starts_at: "2026-09-20T04:00:00.000Z" }),
    item("CANCELLED", { starts_at: "2026-09-25T04:00:00.000Z", cancellation_reason: "Holiday" }),
  ];
  const f = overrides.filters ?? filters();
  return {
    configured: true,
    loadError: null,
    accessNotice: null,
    enrolment: READY.enrolment,
    filters: f,
    filterError: null,
    total: visible.length,
    summary: summarizeStudentAssessments(visible, NOW),
    items: filterStudentAssessments(visible, f, NOW, TZ),
    subjects: studentSubjectOptions(visible),
    nowIso: NOW,
    timeZone: TZ,
    ...overrides,
  };
}

beforeEach(() => {
  state.configured = true;
  state.profile = { ...PROFILE };
  state.enrolments = [enrolmentRow()];
  state.records = [];
  state.scopes = [];
  state.queries = [];
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Student navigation and routes", () => {
  it("SNAV-01 Student nav has Assessments after My Attendance", () => {
    const keys = studentNavLinks.map((l) => l.key);
    expect(keys.indexOf("assessments")).toBe(keys.indexOf("attendance") + 1);
    expect(resolveSidebarLinks("Student", "ACADEMICS").find((l) => l.key === "assessments")).toMatchObject({
      label: "Assessments",
      href: "/academics/student/assessments",
    });
  });

  it("SROUTE-01 list and detail routes use the Student guard and loaders", () => {
    const layout = read("src/app/(protected)/student/layout.tsx");
    expect(layout).toContain("DashboardShell");
    expect(layout).toContain('roleLabel="Student"');

    const base = "src/app/(protected)/student/assessments";
    const pages = {
      [`${base}/page.tsx`]: "loadStudentAssessmentListPage",
      [`${base}/[id]/page.tsx`]: "loadStudentAssessmentDetailPage",
    };
    for (const [file, loader] of Object.entries(pages)) {
      const src = read(file);
      expect(src).toContain('guardRoleRoute(["STUDENT"])');
      expect(src).toContain(loader);
      expect(src).not.toContain("DashboardShell");
      expect(src).not.toContain('roleLabel="Student"');
      expect(src).not.toContain('sidebarCurrent="assessments"');
      expect(src).not.toMatch(/searchParams\.(institution|programme|batch|semester|section|student)/i);
    }
    expect(read(`${base}/error.tsx`)).toContain("AssessmentRouteError");
    expect(read(`${base}/loading.tsx`)).toContain("AssessmentListSkeleton");
  });

  it("SROUTE-02 there is no Student create or edit route", () => {
    const base = path.resolve(process.cwd(), "src/app/(protected)/student/assessments");
    expect(existsSync(path.join(base, "new"))).toBe(false);
    expect(existsSync(path.join(base, "[id]", "edit"))).toBe(false);
  });
});

describe("Student access resolution", () => {
  it("SACC-01 ACTIVE profile with one ACTIVE enrolment is READY with friendly labels", () => {
    expect(READY.enrolment).toMatchObject({
      institutionId: INSTITUTION,
      programmeId: ID.programme,
      batchId: ID.batch,
      semesterId: ID.semester,
      sectionId: ID.sectionA,
      programmeLabel: "BCA — Computer Applications",
      sectionLabel: "A",
    });
    expect(studentAccessNotice(READY)).toBeNull();
  });

  it("SACC-02 missing or inactive profiles are blocked with a notice", () => {
    expect(resolveStudentAssessmentAccess(null, [enrolmentRow()])).toEqual({ state: "NO_PROFILE" });
    for (const status of ["INACTIVE", "COMPLETED", "DISCONTINUED"]) {
      expect(resolveStudentAssessmentAccess({ ...PROFILE, status }, [enrolmentRow()])).toEqual({
        state: "INACTIVE_PROFILE",
      });
    }
    expect(studentAccessNotice({ state: "INACTIVE_PROFILE" })).toBe(STUDENT_ACCESS_MESSAGES.INACTIVE_PROFILE);
  });

  it("SACC-03 CLOSED, foreign and ambiguous enrolments never grant access", () => {
    expect(resolveStudentAssessmentAccess(PROFILE, [enrolmentRow({ status: "CLOSED" })])).toEqual({
      state: "NO_ACTIVE_ENROLMENT",
    });
    expect(
      resolveStudentAssessmentAccess(PROFILE, [enrolmentRow({ student_profile_id: "someone-else" })]),
    ).toEqual({ state: "NO_ACTIVE_ENROLMENT" });
    expect(
      resolveStudentAssessmentAccess(PROFILE, [enrolmentRow({ institution_id: OTHER_INSTITUTION })]),
    ).toEqual({ state: "NO_ACTIVE_ENROLMENT" });
    expect(
      resolveStudentAssessmentAccess(PROFILE, [enrolmentRow(), enrolmentRow({ section_id: ID.sectionB })]),
    ).toEqual({ state: "NO_ACTIVE_ENROLMENT" });
    const withClosed = resolveStudentAssessmentAccess(PROFILE, [
      enrolmentRow({ status: "CLOSED", section_id: ID.sectionB }),
      enrolmentRow(),
    ]);
    expect(withClosed.state === "READY" && withClosed.enrolment.sectionId).toBe(ID.sectionA);
  });
});

describe("Student visibility", () => {
  it("SVIS-01 wrong section, semester, batch, programme or institution is hidden", () => {
    const wrong: Array<Partial<StudentAssessmentRecord>> = [
      { section_id: ID.sectionB },
      { semester_id: ID.otherSemester },
      { batch_id: ID.otherBatch },
      { programme_id: ID.otherProgramme },
      { institution_id: OTHER_INSTITUTION },
    ];
    expect(isStudentAssessmentVisible(record(), READY)).toBe(true);
    for (const overrides of wrong) {
      expect(isStudentAssessmentVisible(record(overrides), READY)).toBe(false);
    }
  });

  it("SVIS-02 DRAFT is never visible; SCHEDULED and COMPLETED are", () => {
    expect(isStudentAssessmentVisible(record({ status: "DRAFT" }), READY)).toBe(false);
    expect(
      isStudentAssessmentVisible(
        record({ status: "DRAFT", student_visible_at: "2026-10-01T00:00:00.000Z" }),
        READY,
      ),
    ).toBe(false);
    expect(isStudentAssessmentVisible(record({ status: "SCHEDULED" }), READY)).toBe(true);
    expect(isStudentAssessmentVisible(record({ status: "COMPLETED" }), READY)).toBe(true);
  });

  it("SVIS-03 CANCELLED is visible only if it was previously shown to students", () => {
    expect(isStudentAssessmentVisible(record({ status: "CANCELLED", student_visible_at: null }), READY)).toBe(
      false,
    );
    expect(isStudentAssessmentVisible(record({ status: "CANCELLED" }), READY)).toBe(true);
  });

  it("SVIS-04 nothing is visible without READY access", () => {
    for (const access of [null, { state: "NO_PROFILE" }, { state: "NO_ACTIVE_ENROLMENT" }] as const) {
      expect(isStudentAssessmentVisible(record(), access)).toBe(false);
    }
  });

  it("SVIS-05 view models carry no staff or audit fields; reason only when cancelled", () => {
    const detail = toStudentAssessmentDetail(record({ status: "COMPLETED", cancellation_reason: "stale" }));
    expect(detail.cancellationReason).toBeNull();
    expect(toStudentAssessmentDetail(record({ status: "CANCELLED", cancellation_reason: "Holiday" }))).toMatchObject(
      { cancellationReason: "Holiday" },
    );
    const keys = Object.keys(detail).join(" ");
    expect(keys).not.toMatch(/created|updated|visible|institution|facult|marks_obtained/i);
  });
});

describe("Student URL parameters", () => {
  it("SURL-01 scope parameters are ignored when parsing filters", () => {
    const { filters: parsed } = parseStudentAssessmentFilters({
      institutionId: OTHER_INSTITUTION,
      programmeId: ID.otherProgramme,
      batchId: ID.otherBatch,
      semesterId: ID.otherSemester,
      sectionId: ID.sectionB,
      studentId: "someone-else",
      student_id: "someone-else",
      view: "completed",
      subjectId: ID.subjectMa,
    });
    expect(parsed).toEqual(filters({ view: "completed", subjectId: ID.subjectMa }));
  });

  it("SURL-02 the loader always queries with the enrolment scope", async () => {
    await loadStudentAssessmentListPage(SESSION, {
      institutionId: OTHER_INSTITUTION,
      sectionId: ID.sectionB,
      semesterId: ID.otherSemester,
      student_id: "someone-else",
    });
    expect(state.scopes).toEqual([
      {
        institutionId: INSTITUTION,
        programmeId: ID.programme,
        batchId: ID.batch,
        semesterId: ID.semester,
        sectionId: ID.sectionA,
      },
    ]);
    const enrolmentQuery = state.queries.find((q) => q.table === "student_academic_enrolments");
    expect(enrolmentQuery?.eq).toEqual(
      expect.arrayContaining([
        ["student_profile_id", PROFILE.id],
        ["status", "ACTIVE"],
        ["institution_id", INSTITUTION],
      ]),
    );
  });

  it("SURL-03 invalid values fall back safely and inverted dates report an error", () => {
    const { filters: parsed, error } = parseStudentAssessmentFilters({
      view: "drafts",
      type: "NOT_A_TYPE",
      subjectId: "not-a-uuid",
      from: "2026-10-10",
      to: "2026-10-01",
    });
    expect(parsed.view).toBe("upcoming");
    expect(parsed.assessmentType).toBe("");
    expect(parsed.subjectId).toBe("");
    expect(error).toMatch(/From date/);
    expect(studentAssessmentListHref(filters())).toBe("/academics/student/assessments");
    expect(studentAssessmentListHref(filters({ view: "cancelled", search: "unit" }))).toBe(
      "/academics/student/assessments?view=cancelled&q=unit",
    );
  });
});

describe("Upcoming and filters", () => {
  it("SUP-01 upcoming means SCHEDULED and not yet finished", () => {
    expect(isUpcomingStudentAssessment(item("SCHEDULED", { starts_at: "2026-10-06T04:00:00.000Z" }), NOW)).toBe(
      true,
    );
    expect(isUpcomingStudentAssessment(item("SCHEDULED", { starts_at: "2026-10-04T04:00:00.000Z" }), NOW)).toBe(
      false,
    );
    expect(
      isUpcomingStudentAssessment(
        item("SCHEDULED", { starts_at: "2026-10-05T04:30:00.000Z", ends_at: "2026-10-05T06:00:00.000Z" }),
        NOW,
      ),
    ).toBe(true);
    expect(isUpcomingStudentAssessment(item("COMPLETED", { starts_at: "2026-10-06T04:00:00.000Z" }), NOW)).toBe(
      false,
    );
    expect(isUpcomingStudentAssessment(item("CANCELLED", { starts_at: "2026-10-06T04:00:00.000Z" }), NOW)).toBe(
      false,
    );
  });

  it("SUP-02 upcoming view sorts soonest first; summary counts by state", () => {
    const later = item("SCHEDULED", { starts_at: "2026-10-09T04:00:00.000Z" });
    const sooner = item("SCHEDULED", { starts_at: "2026-10-06T04:00:00.000Z" });
    const done = item("COMPLETED");
    const cancelled = item("CANCELLED");
    const all = [later, done, sooner, cancelled];
    expect(filterStudentAssessments(all, filters(), NOW, TZ).map((i) => i.id)).toEqual([sooner.id, later.id]);
    expect(summarizeStudentAssessments(all, NOW)).toEqual({ upcoming: 2, completed: 1, cancelled: 1 });
    expect(filterStudentAssessments(all, filters({ view: "all" }), NOW, TZ)).toHaveLength(4);
  });

  it("SUP-03 day labels use institution time and never count down", () => {
    expect(studentAssessmentDayLabel("2026-10-05T10:00:00.000Z", NOW, TZ)).toBe("Today");
    expect(studentAssessmentDayLabel("2026-10-06T04:00:00.000Z", NOW, TZ)).toBe("Tomorrow");
    expect(studentAssessmentDayLabel("2026-10-09T04:00:00.000Z", NOW, TZ)).toBeNull();
    expect(studentAssessmentDayLabel("2026-10-05T10:00:00.000Z", NOW, null)).toBeNull();
  });

  it("SFIL-01 subject filter keeps only that subject", () => {
    const cs = item("SCHEDULED");
    const ma = item("SCHEDULED", { subject_id: ID.subjectMa, subjectLabel: "MA101 — Mathematics" });
    expect(filterStudentAssessments([cs, ma], filters({ subjectId: ID.subjectMa }), NOW, TZ)).toEqual([ma]);
    expect(studentSubjectOptions([cs, ma, cs]).map((s) => s.id)).toEqual([ID.subjectCs, ID.subjectMa]);
  });

  it("SFIL-02 type, search and date range filters", () => {
    const test = item("SCHEDULED", { title: "Unit Test 1", starts_at: "2026-10-06T04:00:00.000Z" });
    const quiz = item("SCHEDULED", {
      title: "Weekly Quiz",
      assessment_type: "QUIZ",
      starts_at: "2026-10-12T04:00:00.000Z",
    });
    expect(filterStudentAssessments([test, quiz], filters({ assessmentType: "QUIZ" }), NOW, TZ)).toEqual([quiz]);
    expect(filterStudentAssessments([test, quiz], filters({ search: "unit" }), NOW, TZ)).toEqual([test]);
    expect(
      filterStudentAssessments([test, quiz], filters({ fromDate: "2026-10-10", toDate: "2026-10-31" }), NOW, TZ),
    ).toEqual([quiz]);
  });
});

describe("Student loaders", () => {
  it("SLOAD-01 unconfigured database yields an empty list and no detail", async () => {
    state.configured = false;
    state.records = [record()];
    const list = await loadStudentAssessmentListPage(SESSION, {});
    expect(list).toMatchObject({ configured: false, total: 0, items: [], access: null });
    const detail = await loadStudentAssessmentDetailPage(SESSION, (state.records[0] as { id: string }).id);
    expect(detail.assessment).toBeNull();
    expect(state.scopes).toEqual([]);
  });

  it("SLOAD-02 inactive profile or CLOSED enrolment blocks without querying assessments", async () => {
    state.profile = { ...PROFILE, status: "INACTIVE" };
    expect((await loadStudentAssessmentListPage(SESSION, {})).access).toEqual({ state: "INACTIVE_PROFILE" });
    state.profile = { ...PROFILE };
    state.enrolments = [enrolmentRow({ status: "CLOSED" })];
    expect((await loadStudentAssessmentListPage(SESSION, {})).access).toEqual({ state: "NO_ACTIVE_ENROLMENT" });
    state.profile = null;
    expect((await loadStudentAssessmentListPage(SESSION, {})).access).toEqual({ state: "NO_PROFILE" });
    expect(state.scopes).toEqual([]);
  });

  it("SLOAD-03 records the service returns are re-checked against the enrolment", async () => {
    const visible = record({ title: "Visible" });
    state.records = [
      visible,
      record({ status: "DRAFT" }),
      record({ status: "CANCELLED", student_visible_at: null }),
      record({ section_id: ID.sectionB }),
      record({ institution_id: OTHER_INSTITUTION }),
    ];
    const list = await loadStudentAssessmentListPage(SESSION, { view: "all" });
    expect(list.total).toBe(1);
    expect(list.items.map((i) => i.id)).toEqual([visible.id]);
  });

  it("SLOAD-04 out-of-scope, draft and malformed ids are reported as not found", async () => {
    const outOfScope = record({ section_id: ID.sectionB });
    const draft = record({ status: "DRAFT" });
    const visible = record();
    state.records = [outOfScope, draft, visible];
    expect((await loadStudentAssessmentDetailPage(SESSION, outOfScope.id)).assessment).toBeNull();
    expect((await loadStudentAssessmentDetailPage(SESSION, draft.id)).assessment).toBeNull();
    expect((await loadStudentAssessmentDetailPage(SESSION, "20000000-0000-4000-8000-999999999999")).assessment).toBeNull();
    const callsBefore = state.scopes.length;
    expect((await loadStudentAssessmentDetailPage(SESSION, "../other")).assessment).toBeNull();
    expect(state.scopes.length).toBe(callsBefore);
    expect((await loadStudentAssessmentDetailPage(SESSION, visible.id)).assessment?.id).toBe(visible.id);
  });

  it("SSVC-01 the Student service exposes only reads and is persistence-wired", async () => {
    const source = read("src/server/services/academic-assessments/service.ts");
    const studentBlock = source.slice(
      source.indexOf("const studentAssessmentService"),
      source.indexOf("export function getAcademicAssessmentService"),
    );
    expect(studentBlock).toContain("listMyAssessments");
    expect(studentBlock).toContain("getMyAssessment");
    expect(studentBlock).not.toContain("createAssessment");
    expect(studentBlock).not.toContain("cancelAssessment");
    expect(source).toContain('not("student_visible_at", "is", null)');
    expect(source).toContain('in("status", ["SCHEDULED", "COMPLETED", "CANCELLED"])');
    const actual = await vi.importActual<typeof import("@/server/services/academic-assessments/service")>(
      "@/server/services/academic-assessments/service",
    );
    const service = actual.getStudentAssessmentService();
    expect(Object.keys(service).sort()).toEqual(["getMyAssessment", "listMyAssessments"]);
  });
});

describe("Student views", () => {
  it("SUI-01 list shows Upcoming, Completed and Cancelled cards only", () => {
    const text = visibleText(render(createElement(StudentAssessmentListView, listViewProps())));
    expect(text).toContain("Upcoming Assessments");
    expect(text).toContain("Completed Assessments");
    expect(text).toContain("Cancelled");
    expect(text).not.toMatch(/\bDraft\b|\bTotal\b/);
    expect(text).toContain("BCA — Computer Applications · 2025 · Semester 1 · Section A");
  });

  it("SUI-02 upcoming cards show day labels, instructions and labelled View links only", () => {
    const html = render(createElement(StudentAssessmentListView, listViewProps()));
    expect(html).toContain('aria-label="Upcoming assessments"');
    expect(html).toContain('data-day-label="Today"');
    expect(html).toContain('data-day-label="Tomorrow"');
    expect(html).toContain('data-instructions="true"');
    expect(html).toMatch(/aria-label="View SCHEDULED assessment \d+"/);
    expect(new Set(actionKeys(html))).toEqual(new Set(["VIEW"]));
    expect(html).not.toContain('name="status"');
    expect(html).toContain('aria-current="page"');
  });

  it("SUI-03 completed view uses the read-only table with student columns", () => {
    const html = render(
      createElement(StudentAssessmentListView, listViewProps({ filters: filters({ view: "completed" }) })),
    );
    expect(html).toContain('data-table-layout="student"');
    const headers = [...html.matchAll(/<th scope="col"[^>]*>([^<]+)<\/th>/g)].map((m) => m[1].trim());
    expect(headers).toEqual(["Assessment", "Type", "Subject", "Date", "Time", "Maximum Marks", "Status", "Action"]);
    expect(new Set(actionKeys(html))).toEqual(new Set(["VIEW"]));
  });

  it("SUI-04 no mutation controls, UUIDs, Delete or Marks-derived wording", () => {
    for (const view of ["upcoming", "completed", "cancelled", "all"] as const) {
      const html = render(createElement(StudentAssessmentListView, listViewProps({ filters: filters({ view }) })));
      const text = visibleText(html);
      expect(text).not.toMatch(UUID_RE);
      expect(text).not.toMatch(/\b(Create|Edit|Schedule|Reschedule|Complete|Cancel|Delete)\b/);
      expect(text).not.toMatch(MARKS_RESULT_RE);
      expect(text).not.toMatch(/Marks:\s*--/);
      expect(html).not.toMatch(/<form[^>]*method="post"/i);
    }
  });

  it("SUI-05 empty states distinguish no upcoming from no assessments at all", () => {
    const upcomingEmpty = listViewProps({ items: [] });
    expect(visibleText(render(createElement(StudentAssessmentListView, upcomingEmpty)))).toContain(
      "No upcoming assessments.",
    );
    const none = listViewProps({ total: 0, items: [], summary: { upcoming: 0, completed: 0, cancelled: 0 } });
    const text = visibleText(render(createElement(StudentAssessmentListView, none)));
    expect(text).toContain("No assessments are available for your current academic enrolment.");
    expect(text).not.toContain("Upcoming Assessments");
  });

  it("SUI-06 access notices replace the list; load errors are safe", () => {
    const blocked = render(
      createElement(
        StudentAssessmentListView,
        listViewProps({ accessNotice: STUDENT_ACCESS_MESSAGES.NO_ACTIVE_ENROLMENT, enrolment: null }),
      ),
    );
    expect(blocked).toContain('data-access-notice="true"');
    expect(blocked).not.toContain("data-table-layout");
    expect(blocked).not.toContain("Upcoming assessments");
    const failed = render(
      createElement(StudentAssessmentListView, listViewProps({ loadError: "Your assessments could not be loaded." })),
    );
    expect(failed).toContain("Your assessments could not be loaded.");
    expect(failed).not.toContain("data-table-layout");
  });

  it("SUI-07 detail shows student fields without audit internals", () => {
    const detail = toStudentAssessmentDetail(
      record({
        status: "CANCELLED",
        title: "Mid-term Test",
        instructions: "Bring your ID card.",
        cancellation_reason: "Rescheduled by the department",
      }),
    );
    const html = render(
      createElement(StudentAssessmentDetailView, {
        id: detail.id,
        configured: true,
        loadError: null,
        accessNotice: null,
        assessment: detail,
        timeZone: TZ,
      }),
    );
    const text = visibleText(html);
    expect(html).toContain('data-audience="student"');
    for (const label of ["Mid-term Test", "CS101 — Programming", "BCA — Computer Applications", "Semester 1"]) {
      expect(text).toContain(label);
    }
    expect(text).toContain("Bring your ID card.");
    expect(text).toContain("Cancellation reason");
    expect(text).toContain("Rescheduled by the department");
    expect(text).not.toMatch(/Created by|Created at|Updated at|Student visibility/);
    expect(text).not.toMatch(UUID_RE);
    expect(text).not.toMatch(MARKS_RESULT_RE);
    expect(actionKeys(html)).toEqual([]);
  });

  it("SUI-08 not found reveals nothing about the requested id", () => {
    const id = "20000000-0000-4000-8000-000000000abc";
    const html = render(
      createElement(StudentAssessmentDetailView, {
        id,
        configured: true,
        loadError: null,
        accessNotice: null,
        assessment: null,
        timeZone: TZ,
      }),
    );
    const text = visibleText(html);
    expect(text).toContain("Assessment not found.");
    expect(text).not.toContain(id);
    expect(text).not.toMatch(/not authori[sz]ed/i);
  });
});

describe("Student sources", () => {
  it("SSRC-01 no persistence shortcuts, deletes or Marks fields", () => {
    const files = [
      "src/lib/academic/assessment-student.ts",
      "src/server/services/academic-assessments/student-workspace.ts",
      "src/components/academic-assessments/student-assessment-views.tsx",
      "src/app/(protected)/student/assessments/page.tsx",
      "src/app/(protected)/student/assessments/[id]/page.tsx",
    ];
    for (const file of files) {
      const src = read(file);
      expect(src).not.toMatch(/localStorage|sessionStorage/);
      expect(src).not.toMatch(/delete/i);
      expect(src).not.toMatch(/\b(GPA|CGPA|grade|pass\/fail|marks_obtained|score)\b/);
      expect(src).not.toMatch(/\.(insert|update|upsert|rpc)\(/);
    }
  });
});
