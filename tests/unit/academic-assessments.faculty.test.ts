import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/academics/faculty/assessments",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

import { AcademicAssessmentForm } from "@/components/academic-assessments/academic-assessment-form";
import { AssessmentActions } from "@/components/academic-assessments/assessment-actions";
import { AcademicAssessmentTable } from "@/components/academic-assessments/assessment-table";
import {
  AssessmentCreateView,
  AssessmentDetailView,
  AssessmentListView,
} from "@/components/academic-assessments/assessment-views";
import { facultyNavLinks } from "@/components/layout/app-nav-links";
import {
  FACULTY_ACCESS_MESSAGES,
  facultyAccessNotice,
  facultyAssessmentScopeOptions,
  facultyAssignmentDateError,
  facultyAssignmentScope,
  findFacultyAssignmentForScope,
  resolveFacultyAssessmentAccess,
  restrictFacultyAssessmentFilters,
  validateFacultyCreateAssessmentForm,
  validateFacultyDraftAssessmentForm,
  validateFacultyRescheduleForm,
  type FacultyAssessmentAssignment,
  type FacultyAssignmentRow,
} from "@/lib/academic/assessment-faculty";
import { EMPTY_ASSESSMENT_FORM, type AssessmentFormValues } from "@/lib/academic/assessment-form";
import type { AssessmentListResult } from "@/lib/academic/assessment-service-contract";
import {
  EMPTY_ASSESSMENT_FILTERS,
  EMPTY_ASSESSMENT_SUMMARY,
  FACULTY_ASSESSMENTS_PATH,
  type AssessmentDetail,
  type AssessmentListItem,
} from "@/lib/academic/assessment-ui";
import type { FacultyAccessProfile } from "@/lib/academic/faculty-access";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { getFacultyAssessmentService } from "@/server/services/academic-assessments/service";
import type { AcademicAssessmentStatus } from "@/types/academic-assessments";

const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);
const TZ = "Asia/Kolkata";
const TODAY = "2026-09-28";
const INSTITUTION = "00000000-0000-4000-8000-000000000001";
const OTHER_INSTITUTION = "00000000-0000-4000-8000-000000000002";
const PROFILE: FacultyAccessProfile = {
  id: "00000000-0000-4000-8000-0000000000f1",
  institution_id: INSTITUTION,
  status: "ACTIVE",
};

const ID = {
  programme: "10000000-0000-4000-8000-000000000001",
  batch: "10000000-0000-4000-8000-000000000002",
  semester: "10000000-0000-4000-8000-000000000003",
  sectionA: "10000000-0000-4000-8000-00000000000a",
  sectionB: "10000000-0000-4000-8000-00000000000b",
  subjectCs: "10000000-0000-4000-8000-0000000000c1",
  subjectMa: "10000000-0000-4000-8000-0000000000c2",
};

function row(overrides: Partial<FacultyAssignmentRow> & { id: string }): FacultyAssignmentRow {
  return {
    institution_id: INSTITUTION,
    faculty_profile_id: PROFILE.id,
    programme_id: ID.programme,
    batch_id: ID.batch,
    semester_id: ID.semester,
    section_id: ID.sectionA,
    subject_id: ID.subjectCs,
    status: "ACTIVE",
    effective_from: "2026-06-01",
    effective_to: null,
    subjects: { name: "Programming", code: "CS101" },
    programmes: { name: "Computer Applications", code: "BCA" },
    batches: { name: "2025" },
    semesters: { name: "Semester 1" },
    sections: { name: "A" },
    ...overrides,
  };
}

/** CS101 in section A (open-ended) and MA101 in section B (ends 2026-12-31). */
const OWN_ROWS = [
  row({ id: "30000000-0000-4000-8000-000000000001" }),
  row({
    id: "30000000-0000-4000-8000-000000000002",
    section_id: ID.sectionB,
    subject_id: ID.subjectMa,
    subjects: { name: "Mathematics", code: "MA101" },
    sections: { name: "B" },
    effective_to: "2026-12-31",
  }),
];

function readyAssignments(): FacultyAssessmentAssignment[] {
  const access = resolveFacultyAssessmentAccess(PROFILE, OWN_ROWS, TODAY);
  if (access.state !== "READY") throw new Error("expected READY");
  return access.assignments;
}

const ASSIGNMENTS = readyAssignments();
const CS_A = ASSIGNMENTS.find((a) => a.subjectId === ID.subjectCs)!;
const MA_B = ASSIGNMENTS.find((a) => a.subjectId === ID.subjectMa)!;

function values(overrides: Partial<AssessmentFormValues> = {}): AssessmentFormValues {
  return {
    ...EMPTY_ASSESSMENT_FORM,
    ...facultyAssignmentScope(CS_A),
    title: "Unit Test 1",
    assessmentType: "INTERNAL_TEST",
    startDate: "2026-10-05",
    startTime: "09:30",
    maximumMarks: "50",
    ...overrides,
  };
}

function item(status: AcademicAssessmentStatus, n: number): AssessmentListItem {
  return {
    id: `20000000-0000-4000-8000-00000000000${n}`,
    title: `${status} assessment`,
    assessmentType: "QUIZ",
    status,
    subjectLabel: "CS101 — Programming",
    programmeLabel: "BCA — Computer Applications",
    batchLabel: "2025",
    semesterLabel: "Semester 1",
    sectionLabel: "A",
    startsAt: "2026-10-05T04:00:00.000Z",
    endsAt: null,
    maximumMarks: 20,
    studentVisibleAt: status === "DRAFT" ? null : "2026-10-01T00:00:00.000Z",
  };
}

function detail(status: AcademicAssessmentStatus, overrides: Partial<AssessmentDetail> = {}): AssessmentDetail {
  return {
    ...item(status, 1),
    programmeId: ID.programme,
    batchId: ID.batch,
    semesterId: ID.semester,
    sectionId: ID.sectionA,
    subjectId: ID.subjectCs,
    instructions: null,
    cancellationReason: null,
    createdByLabel: "Dr. Rao",
    createdAt: "2026-09-28T04:00:00.000Z",
    updatedAt: "2026-09-28T05:00:00.000Z",
    ...overrides,
  };
}

const EMPTY_LIST: AssessmentListResult = {
  persistence: "UNAVAILABLE",
  items: [],
  summary: { ...EMPTY_ASSESSMENT_SUMMARY },
  total: 0,
  page: 1,
  pageCount: 1,
};

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const visibleText = (html: string) => html.replace(/<[^>]+>/g, " ");
const actionKeys = (html: string) => [...html.matchAll(/data-action="([A-Z_]+)"/g)].map((m) => m[1]);
const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8");

describe("Faculty navigation and routes", () => {
  it("FNAV-01 Faculty sidebar resolves the Assessments link", () => {
    expect(facultyNavLinks.find((l) => l.key === "assessments")?.href).toBe("/academics/faculty/assessments");
    expect(resolveSidebarLinks("Faculty", "ACADEMICS").some((l) => l.key === "assessments")).toBe(true);
    expect(
      resolveSidebarLinks("Student", "ACADEMICS").find((l) => l.key === "assessments")?.href,
    ).toBe("/academics/student/assessments");
  });

  it("FROUTE-01 list, create and detail routes use the Faculty guard and loaders", () => {
    const base = "src/app/(protected)/faculty/assessments";
    const pages = {
      [`${base}/page.tsx`]: "loadFacultyAssessmentListPage",
      [`${base}/new/page.tsx`]: "loadFacultyAssessmentCreatePage",
      [`${base}/[id]/page.tsx`]: "loadFacultyAssessmentDetailPage",
    };
    const facultyLayout = read("src/app/(protected)/faculty/layout.tsx");
    expect(facultyLayout).toContain("DashboardShell");
    expect(facultyLayout).toContain('roleLabel="Faculty"');
    for (const [file, loader] of Object.entries(pages)) {
      const src = read(file);
      expect(src).toContain('guardRoleRoute(["FACULTY"])');
      expect(src).not.toContain("DashboardShell");
      expect(src).toContain(loader);
      expect(src).not.toContain("loadAssessmentListPage");
    }
    expect(read(`${base}/error.tsx`)).toContain("AssessmentRouteError");
    expect(read(`${base}/loading.tsx`)).toContain("AssessmentListSkeleton");
  });
});

describe("Faculty access resolution", () => {
  it("FACC-01 missing or inactive profile is reported, not treated as empty", () => {
    expect(resolveFacultyAssessmentAccess(null, OWN_ROWS, TODAY)).toEqual({ state: "NO_PROFILE" });
    expect(resolveFacultyAssessmentAccess({ ...PROFILE, status: "INACTIVE" }, OWN_ROWS, TODAY)).toEqual({
      state: "INACTIVE_PROFILE",
    });
    expect(facultyAccessNotice({ state: "INACTIVE_PROFILE" })).toBe(FACULTY_ACCESS_MESSAGES.INACTIVE_PROFILE);
    expect(facultyAccessNotice(null)).toBeNull();
  });

  it("FACC-02 only own ACTIVE assignments in the same institution are usable", () => {
    const access = resolveFacultyAssessmentAccess(
      PROFILE,
      [
        ...OWN_ROWS,
        row({ id: "x-other-profile", faculty_profile_id: "someone-else", subject_id: "s-other-1" }),
        row({ id: "x-inactive", status: "INACTIVE", subject_id: "s-other-2" }),
        row({ id: "x-institution", institution_id: OTHER_INSTITUTION, subject_id: "s-other-3" }),
      ],
      TODAY,
    );
    expect(access.state).toBe("READY");
    if (access.state !== "READY") return;
    expect(access.assignments.map((a) => a.id).sort()).toEqual(OWN_ROWS.map((r) => r.id).sort());
  });

  it("FACC-03 ended assignments are unavailable; future ones remain", () => {
    const ended = row({ id: "x-ended", effective_from: "2026-01-01", effective_to: "2026-09-27" });
    const future = row({ id: "x-future", effective_from: "2027-01-01", effective_to: null });
    expect(resolveFacultyAssessmentAccess(PROFILE, [ended], TODAY)).toEqual({ state: "NO_ASSIGNMENTS" });
    const access = resolveFacultyAssessmentAccess(PROFILE, [ended, future], TODAY);
    expect(access.state === "READY" && access.assignments.map((a) => a.id)).toEqual(["x-future"]);
  });

  it("FACC-04 without a valid today, bounded assignments fail closed", () => {
    const access = resolveFacultyAssessmentAccess(PROFILE, OWN_ROWS, "");
    expect(access.state === "READY" && access.assignments.map((a) => a.subjectId)).toEqual([ID.subjectCs]);
  });

  it("FACC-05 labels are friendly and never UUIDs", () => {
    expect(CS_A.subjectLabel).toBe("CS101 — Programming");
    expect(CS_A.programmeLabel).toBe("BCA — Computer Applications");
    for (const a of ASSIGNMENTS) {
      expect(`${a.subjectLabel} ${a.programmeLabel} ${a.batchLabel} ${a.sectionLabel}`).not.toMatch(UUID_RE);
    }
  });
});

describe("Faculty scope is limited to exact assignments", () => {
  it("FSCOPE-01 filter options contain only assigned subjects and sections", () => {
    const options = facultyAssessmentScopeOptions(ASSIGNMENTS);
    expect(options.subjects.map((s) => s.id).sort()).toEqual([ID.subjectCs, ID.subjectMa].sort());
    expect(options.sections.map((s) => s.id).sort()).toEqual([ID.sectionA, ID.sectionB].sort());
  });

  it("FSCOPE-02 wrong subject or wrong section is not an assignment", () => {
    const wrongSection = { ...facultyAssignmentScope(CS_A), sectionId: ID.sectionB };
    const wrongSubject = { ...facultyAssignmentScope(CS_A), subjectId: ID.subjectMa };
    expect(findFacultyAssignmentForScope(ASSIGNMENTS, wrongSection)).toBeNull();
    expect(findFacultyAssignmentForScope(ASSIGNMENTS, wrongSubject)).toBeNull();
    for (const scope of [wrongSection, wrongSubject]) {
      const result = validateFacultyCreateAssessmentForm(values(scope), ASSIGNMENTS);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors.scope).toMatch(/teaching assignments/);
    }
  });

  it("FSCOPE-03 URL filters outside the assignments are rejected; programme/batch/semester dropped", () => {
    const outside = restrictFacultyAssessmentFilters(
      { ...EMPTY_ASSESSMENT_FILTERS, subjectId: "10000000-0000-4000-8000-0000000000ff", programmeId: ID.programme },
      ASSIGNMENTS,
    );
    expect(outside.error).toMatch(/teaching assignments/);
    expect(outside.filters.programmeId).toBe("");
    const inside = restrictFacultyAssessmentFilters(
      { ...EMPTY_ASSESSMENT_FILTERS, subjectId: ID.subjectCs, sectionId: ID.sectionA },
      ASSIGNMENTS,
    );
    expect(inside.error).toBeNull();
  });

  it("FSCOPE-04 create form lists only own assignments and no master scope selects", () => {
    const html = render(
      createElement(AcademicAssessmentForm, {
        mode: "create",
        basePath: FACULTY_ASSESSMENTS_PATH,
        cancelHref: FACULTY_ASSESSMENTS_PATH,
        facultyAssignments: ASSIGNMENTS,
        timeZone: TZ,
      }),
    );
    expect(html).toContain(">Assigned Academic Scope<");
    const options = [...html.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)</g)]
      .filter(([, value]) => ASSIGNMENTS.some((a) => a.id === value))
      .map(([, , label]) => label);
    expect(options).toHaveLength(2);
    expect(options.join(" ")).toContain("CS101 — Programming");
    expect(options.join(" ")).toContain("Section B");
    for (const field of ["programmeId", "batchId", "semesterId", "sectionId", "subjectId"]) {
      expect(html).not.toContain(`name="${field}"`);
    }
    expect(visibleText(html)).not.toMatch(UUID_RE);
  });

  it("FSCOPE-05 a single assignment is preselected", () => {
    const html = render(
      createElement(AcademicAssessmentForm, {
        mode: "create",
        basePath: FACULTY_ASSESSMENTS_PATH,
        cancelHref: FACULTY_ASSESSMENTS_PATH,
        facultyAssignments: [CS_A],
        timeZone: TZ,
      }),
    );
    expect(html).toMatch(new RegExp(`<option value="${CS_A.id}" selected="">`));
    expect(html).toContain("valid from 2026-06-01 onwards");
  });
});

describe("Faculty create and edit validation", () => {
  it("FVAL-01 create uses the assignment's exact scope", () => {
    const result = validateFacultyCreateAssessmentForm(values(), ASSIGNMENTS);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject(facultyAssignmentScope(CS_A));
      expect(result.data.maximumMarks).toBe(50);
    }
  });

  it("FVAL-02 start date must fall inside the assignment window", () => {
    const before = validateFacultyCreateAssessmentForm(values({ startDate: "2026-05-31" }), ASSIGNMENTS);
    expect(!before.ok && before.errors.startDate).toMatch(/valid from 2026-06-01 onwards/);
    const after = validateFacultyCreateAssessmentForm(
      values({ ...facultyAssignmentScope(MA_B), startDate: "2027-01-01" }),
      ASSIGNMENTS,
    );
    expect(!after.ok && after.errors.startDate).toMatch(/from 2026-06-01 to 2026-12-31/);
    expect(facultyAssignmentDateError(MA_B, "2026-12-31")).toBeNull();
  });

  it("FVAL-03 no scope chosen yields one scope error, not five field errors", () => {
    const result = validateFacultyCreateAssessmentForm(values({ ...facultyAssignmentScope(CS_A), programmeId: "" }), ASSIGNMENTS);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.scope).toBeTruthy();
      expect(result.errors.programmeId).toBeUndefined();
    }
  });

  it.each([
    ["0", /greater than zero/],
    ["1001", /cannot exceed 1000/],
    ["12.345", /two decimal places/],
  ])("FVAL-04 maximum marks %s is rejected", (marks, message) => {
    const result = validateFacultyCreateAssessmentForm(values({ maximumMarks: marks }), ASSIGNMENTS);
    expect(!result.ok && result.errors.maximumMarks).toMatch(message);
  });

  it("FVAL-05 schedule validation: start time required, end not before start", () => {
    const noTime = validateFacultyCreateAssessmentForm(values({ startTime: "" }), ASSIGNMENTS);
    expect(!noTime.ok && noTime.errors.startTime).toBeTruthy();
    const backwards = validateFacultyCreateAssessmentForm(
      values({ endDate: "2026-10-05", endTime: "08:00" }),
      ASSIGNMENTS,
    );
    expect(!backwards.ok && backwards.errors.endDate).toMatch(/before the start/);
  });

  it("FVAL-06 draft edit keeps scope fixed and checks the new date", () => {
    const id = detail("DRAFT").id;
    expect(validateFacultyDraftAssessmentForm(id, values(), CS_A).ok).toBe(true);
    const outside = validateFacultyDraftAssessmentForm(id, values({ startDate: "2026-01-10" }), CS_A);
    expect(!outside.ok && outside.errors.startDate).toBeTruthy();
    const noAssignment = validateFacultyDraftAssessmentForm(id, values(), null);
    expect(!noAssignment.ok && noAssignment.errors.form).toMatch(/not assigned/);
  });

  it("FVAL-07 edit form shows the locked scope and no scope controls", () => {
    const html = render(
      createElement(AcademicAssessmentForm, {
        mode: "edit",
        basePath: FACULTY_ASSESSMENTS_PATH,
        cancelHref: `${FACULTY_ASSESSMENTS_PATH}/x`,
        assessment: detail("DRAFT"),
        facultyAssignments: ASSIGNMENTS,
        timeZone: TZ,
      }),
    );
    expect(html).toContain('data-scope-locked="true"');
    expect(html).not.toContain('name="facultyAssignment"');
    for (const field of ["programmeId", "batchId", "semesterId", "sectionId", "subjectId"]) {
      expect(html).not.toContain(`name="${field}"`);
    }
  });

  it("FVAL-08 reschedule is evaluated against the NEW date", () => {
    const id = detail("SCHEDULED").id;
    const schedule = { startDate: "2027-02-01", startTime: "10:00", endDate: "", endTime: "" };
    const outside = validateFacultyRescheduleForm(id, schedule, MA_B);
    expect(!outside.ok && outside.errors.startDate).toMatch(/2026-12-31/);
    expect(validateFacultyRescheduleForm(id, { ...schedule, startDate: "2026-12-01" }, MA_B).ok).toBe(true);
  });
});

describe("Faculty lifecycle actions", () => {
  function actions(
    status: AcademicAssessmentStatus,
    initialDialog: "SCHEDULE" | "RESCHEDULE" | "COMPLETE" | "CANCEL" | null = null,
    assessment: AssessmentDetail = detail(status),
    assignment: FacultyAssessmentAssignment | null = CS_A,
  ) {
    return render(
      createElement(AssessmentActions, {
        assessment,
        role: "FACULTY",
        basePath: FACULTY_ASSESSMENTS_PATH,
        timeZone: TZ,
        initialDialog,
        facultyAssignment: assignment,
      }),
    );
  }

  it("FACT-01 DRAFT offers Edit and Schedule only", () => {
    expect(actionKeys(actions("DRAFT"))).toEqual(["UPDATE_DRAFT", "SCHEDULE"]);
  });

  it("FACT-02 SCHEDULED offers Reschedule and Complete only", () => {
    expect(actionKeys(actions("SCHEDULED"))).toEqual(["RESCHEDULE", "COMPLETE"]);
  });

  it("FACT-03 COMPLETED and CANCELLED are view-only", () => {
    for (const status of ["COMPLETED", "CANCELLED"] as const) {
      const html = actions(status);
      expect(actionKeys(html)).toEqual([]);
      expect(html).toContain('data-read-only="true"');
    }
  });

  it("FACT-04 Faculty never see Cancel or Delete, even via the URL", () => {
    for (const status of ["DRAFT", "SCHEDULED", "COMPLETED", "CANCELLED"] as const) {
      const html = actions(status, "CANCEL");
      expect(actionKeys(html)).not.toContain("CANCEL");
      expect(html).not.toContain("Cancellation reason");
      expect(visibleText(html)).not.toMatch(/\bdelete\b/i);
    }
    const table = render(
      createElement(AcademicAssessmentTable, {
        items: [item("DRAFT", 1), item("SCHEDULED", 2), item("COMPLETED", 3), item("CANCELLED", 4)],
        basePath: FACULTY_ASSESSMENTS_PATH,
        role: "FACULTY",
        timeZone: TZ,
      }),
    );
    expect(actionKeys(table)).not.toContain("CANCEL");
    expect(visibleText(table)).not.toMatch(/\bdelete\b/i);
  });

  it("FACT-05 schedule is blocked when the start date is outside the assignment", () => {
    const outside = actions("DRAFT", "SCHEDULE", detail("DRAFT", { startsAt: "2026-01-10T04:00:00.000Z" }));
    expect(outside).toContain("valid from 2026-06-01 onwards");
    expect(outside).toMatch(/<button[^>]*disabled=""[^>]*>Schedule Assessment</);
    const inside = actions("DRAFT", "SCHEDULE");
    expect(inside).not.toContain('role="alert"');
  });

  it("FACT-06 complete asks for confirmation and shows no marks entry", () => {
    const html = actions("SCHEDULED", "COMPLETE");
    expect(html).toContain("Mark as Completed");
    expect(html).not.toMatch(/<input[^>]*name="(marks|score)/i);
  });

  it("FACT-07 cancelled detail shows the cancellation reason read-only", () => {
    const html = render(
      createElement(AssessmentDetailView, {
        role: "FACULTY",
        basePath: FACULTY_ASSESSMENTS_PATH,
        id: detail("CANCELLED").id,
        configured: true,
        loadError: null,
        detail: {
          persistence: "READY",
          assessment: detail("CANCELLED", { cancellationReason: "Exam clash" }),
        },
        timeZone: TZ,
        editRequested: false,
        initialDialog: null,
        facultyAssignments: ASSIGNMENTS,
      }),
    );
    expect(html).toContain("Exam clash");
    expect(html).toContain('data-read-only="true"');
  });
});

describe("Faculty list, create and detail views", () => {
  const listProps = {
    role: "FACULTY" as const,
    basePath: FACULTY_ASSESSMENTS_PATH,
    configured: true,
    loadError: null,
    filters: EMPTY_ASSESSMENT_FILTERS,
    filterError: null,
    list: EMPTY_LIST,
    scopeOptions: facultyAssessmentScopeOptions(ASSIGNMENTS),
    timeZone: TZ,
  };

  it("FVIEW-01 Overview renders Admissions-parity stat cards including Completion pending", () => {
    const html = render(createElement(AssessmentListView, { ...listProps, canCreate: true }));
    expect(html).toContain('role="tablist"');
    for (const label of [
      "Total assessments",
      "Scheduled assessments",
      "Upcoming assessments",
      "Completion pending",
      "Completed assessments",
    ]) {
      expect(html).toContain(label);
    }
  });

  it("FVIEW-02 Library tab uses Faculty Subject/Section filters without Programme, Batch or Semester", () => {
    const html = render(
      createElement(AssessmentListView, { ...listProps, canCreate: true, ops: "upcoming" }),
    );
    for (const name of ["q", "status", "type", "subjectId", "sectionId", "from", "to"]) {
      expect(html).toContain(`name="${name}"`);
    }
    for (const name of ["programmeId", "batchId", "semesterId"]) {
      expect(html).not.toContain(`name="${name}"`);
    }
  });

  it("FVIEW-03 empty state message; Create CTA only with valid assignments", () => {
    const ready = render(
      createElement(AssessmentListView, { ...listProps, canCreate: true, ops: "upcoming" }),
    );
    expect(ready).toContain("No assessments are available for your assigned subjects.");
    expect(ready).toContain('id="tab-create"');
    const centerSource = read("src/components/academic-assessments/academic-assessment-center-workspace.tsx");
    expect(centerSource).toContain("canCreate ? (");
    expect(centerSource).toContain("<AcademicCreateWizard");
    expect(centerSource).toContain('title="View only"');
    const blocked = render(
      createElement(AssessmentListView, { ...listProps, canCreate: false, ops: "upcoming" }),
    );
    expect(blocked).not.toContain("AcademicCreateWizard");
  });

  it("FVIEW-04 access problems replace the workspace with a notice", () => {
    const html = render(
      createElement(AssessmentListView, {
        ...listProps,
        canCreate: false,
        accessNotice: FACULTY_ACCESS_MESSAGES.NO_ASSIGNMENTS,
      }),
    );
    expect(html).toContain('data-access-notice="true"');
    expect(html).toContain(FACULTY_ACCESS_MESSAGES.NO_ASSIGNMENTS);
    expect(html).not.toContain('role="search"');
    expect(html).not.toContain("Create Assessment");
  });

  it("FVIEW-05 Faculty table columns, with tablet keeping the essentials", () => {
    const html = render(
      createElement(AcademicAssessmentTable, {
        items: [item("DRAFT", 1)],
        basePath: FACULTY_ASSESSMENTS_PATH,
        role: "FACULTY",
        timeZone: TZ,
      }),
    );
    const headers = [...html.matchAll(/<th scope="col"(?: class="([^"]*)")?>([^<]+)<\/th>/g)].map(
      ([, cls = "", label]) => ({ label, hiddenOnTablet: cls.includes("hidden lg:table-cell") }),
    );
    expect(headers.map((h) => h.label)).toEqual([
      "Assessment",
      "Type",
      "Subject",
      "Class / Section",
      "Start",
      "Maximum Marks",
      "Status",
      "Actions",
    ]);
    expect(headers.filter((h) => !h.hiddenOnTablet).map((h) => h.label)).toEqual([
      "Assessment",
      "Subject",
      "Start",
      "Status",
      "Actions",
    ]);
    expect(html).toContain("BCA — Computer Applications · 2025 · Semester 1 · Section A");
    expect(html).toMatch(/<ul class="[^"]*md:hidden/);
    expect(visibleText(html)).not.toMatch(UUID_RE);
  });

  it("FVIEW-06 create view: unwired submit is disabled; access notice replaces the form", () => {
    const ready = render(
      createElement(AssessmentCreateView, {
        basePath: FACULTY_ASSESSMENTS_PATH,
        configured: true,
        loadError: null,
        timeZone: TZ,
        facultyAssignments: ASSIGNMENTS,
      }),
    );
    expect(ready).toContain('data-wiring-state="unwired"');
    expect(ready).toMatch(/<button[^>]*value="draft"[^>]*disabled=""/);
    expect(ready).toMatch(/<button[^>]*value="schedule"[^>]*disabled=""/);
    const blocked = render(
      createElement(AssessmentCreateView, {
        basePath: FACULTY_ASSESSMENTS_PATH,
        configured: true,
        loadError: null,
        timeZone: TZ,
        facultyAssignments: [],
        accessNotice: FACULTY_ACCESS_MESSAGES.NO_PROFILE,
      }),
    );
    expect(blocked).toContain(FACULTY_ACCESS_MESSAGES.NO_PROFILE);
    expect(blocked).not.toContain("<form");
  });

  it("FVIEW-07 unwired detail is not found, never a fake record", () => {
    const html = render(
      createElement(AssessmentDetailView, {
        role: "FACULTY",
        basePath: FACULTY_ASSESSMENTS_PATH,
        id: "20000000-0000-4000-8000-000000000001",
        configured: true,
        loadError: null,
        detail: { persistence: "UNAVAILABLE", assessment: null },
        timeZone: TZ,
        editRequested: false,
        initialDialog: null,
        facultyAssignments: ASSIGNMENTS,
      }),
    );
    expect(html).toContain("Assessment not found.");
  });
});

describe("Faculty service contract", () => {
  it("FSVC-01 Faculty persistence is wired through authenticated RPCs with no cancel", () => {
    const service = read("src/server/services/academic-assessments/service.ts");
    const handlers = read("src/server/actions/academic-assessment-handlers.ts");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).toContain('rpc("create_academic_assessment"');
    expect(service).toContain("isAcademicAssessmentPersistenceWired");
    expect(service).toMatch(/return true/);
    expect(service).not.toContain("createServiceRoleClient");
    expect(handlers).toContain("facultyAssessmentActionHandlers");
    expect(handlers).not.toMatch(/facultyAssessmentActionHandlers[\s\S]*cancel:/);
    expect("cancelAssessment" in getFacultyAssessmentService()).toBe(false);
  });

  it("FSVC-02 Faculty service and handlers expose no cancel operation", () => {
    expect("cancelAssessment" in getFacultyAssessmentService()).toBe(false);
    const contract = read("src/lib/academic/assessment-service-contract.ts");
    const facultyInterface = contract.match(/interface FacultyAssessmentService \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(facultyInterface).toContain("listMyAssessments");
    expect(facultyInterface).toContain("getMyAssessment");
    expect(facultyInterface).not.toMatch(/cancel/i);
    expect(contract).toContain('FacultyAssessmentActionHandlers = Omit<AssessmentActionHandlers, "cancel">');
  });

  it("FSVC-03 no Delete, marks, grades or local storage in Faculty assessment code", () => {
    const sources = [
      "src/lib/academic/assessment-faculty.ts",
      "src/server/services/academic-assessments/faculty-workspace.ts",
      "src/app/(protected)/faculty/assessments/page.tsx",
      "src/app/(protected)/faculty/assessments/new/page.tsx",
      "src/app/(protected)/faculty/assessments/[id]/page.tsx",
    ].map(read);
    for (const src of sources) {
      expect(src).not.toMatch(/delete/i);
      expect(src).not.toMatch(/localStorage|sessionStorage/);
      expect(src).not.toMatch(/\b(GPA|CGPA|grade|pass\/fail|marks_obtained|score)\b/i);
      expect(src).not.toMatch(/\.(insert|update|upsert|rpc)\(/);
    }
  });
});
