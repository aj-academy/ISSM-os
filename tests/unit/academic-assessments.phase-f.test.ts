import { createElement, type ReactNode } from "react";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/academics/admin/assessments",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("@/server/actions/academic-action-modals", () => ({
  loadAssessmentDetailModalAction: vi.fn(async () => ({ ok: false, message: "mocked" })),
}));
vi.mock("@/server/actions/academic-assessments", () => ({
  submitAcademicAssessmentFormAction: vi.fn(),
  submitFacultyAssessmentFormAction: vi.fn(),
  scheduleAcademicAssessmentAction: vi.fn(),
  completeAcademicAssessmentAction: vi.fn(),
  cancelAcademicAssessmentAction: vi.fn(),
  rescheduleAcademicAssessmentAction: vi.fn(),
}));

import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { EMPTY_ASSESSMENT_SCOPE_OPTIONS } from "@/lib/academic/assessment-form";
import {
  ADMIN_ASSESSMENT_REPORTS_PATH,
  COORDINATOR_ASSESSMENT_REPORTS_PATH,
  FACULTY_ASSESSMENT_REPORTS_PATH,
  assessmentReportCopyIsMarksFree,
  assessmentReportExportQuery,
  assessmentReportMetricCards,
  assessmentReportRowsToCsv,
  assessmentReportsPath,
  buildAssessmentReportViewModel,
  canAccessAssessmentReports,
  canExportAssessmentReports,
  emptyAssessmentReportFilters,
  facultyReportItemsStayInAssignmentScope,
  filterAssessmentReportItems,
  parseAssessmentReportFilters,
  parseAssessmentReportKind,
} from "@/lib/academic/assessment-reports";
import {
  ASSESSMENT_SECURITY_MATRIX,
  assessmentPermissionsFor,
  canAssessmentCapability,
  lifecycleRolesMatchSecurityMatrix,
} from "@/lib/academic/assessment-security-matrix";
import {
  ACADEMIC_ASSESSMENT_ACTION_RULES,
  canTransitionAcademicAssessment,
  isAcademicAssessmentShownToStudents,
  isAcademicAssessmentVisibleToStudent,
  nextStudentVisibleAt,
} from "@/lib/academic/assessment-lifecycle";
import {
  buildAssessmentNotificationIntent,
  renderAssessmentNotificationPayload,
} from "@/lib/academic/assessment-notifications";
import { warnAssessmentTimetableOverlap } from "@/lib/academic/assessment-timetable-overlap";
import {
  EMPTY_ASSESSMENT_FILTERS,
  EMPTY_ASSESSMENT_SUMMARY,
  availableAssessmentMutations,
  parseAssessmentDialogAction,
  type AssessmentListItem,
} from "@/lib/academic/assessment-ui";
import { ACADEMIC_ASSESSMENT_STATUSES } from "@/types/academic-assessments";
import type { AssessmentListResult } from "@/lib/academic/assessment-service-contract";

const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);
const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8");
const TZ = "Asia/Kolkata";
const NOW = "2026-10-05T05:00:00.000Z";
const MARKS_RE = /\b(GPA|CGPA|grade|pass\/fail|marks_obtained|score|percentage|rank|result)\b/i;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function item(overrides: Partial<AssessmentListItem> = {}): AssessmentListItem {
  return {
    id: overrides.id ?? "20000000-0000-4000-8000-000000000001",
    title: overrides.title ?? "Unit Test 1",
    assessmentType: overrides.assessmentType ?? "INTERNAL_TEST",
    status: overrides.status ?? "SCHEDULED",
    subjectLabel: overrides.subjectLabel ?? "CS101 — Programming",
    programmeLabel: overrides.programmeLabel ?? "BCA — Computer Applications",
    batchLabel: "2025",
    semesterLabel: "Semester 1",
    sectionLabel: overrides.sectionLabel ?? "A",
    startsAt: overrides.startsAt ?? "2026-10-06T04:00:00.000Z",
    endsAt: overrides.endsAt ?? null,
    maximumMarks: overrides.maximumMarks ?? 50,
    studentVisibleAt: overrides.studentVisibleAt ?? "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

const SCOPED = [
  item({ title: "Upcoming CS", startsAt: "2026-10-06T04:00:00.000Z" }),
  item({
    id: "20000000-0000-4000-8000-000000000002",
    title: "Past Due CS",
    startsAt: "2026-10-04T04:00:00.000Z",
  }),
  item({
    id: "20000000-0000-4000-8000-000000000003",
    title: "Completed CS",
    status: "COMPLETED",
    startsAt: "2026-09-20T04:00:00.000Z",
  }),
  item({
    id: "20000000-0000-4000-8000-000000000004",
    title: "Cancelled CS",
    status: "CANCELLED",
    startsAt: "2026-09-25T04:00:00.000Z",
  }),
  item({
    id: "20000000-0000-4000-8000-000000000005",
    title: "Math Quiz",
    assessmentType: "QUIZ",
    subjectLabel: "MA101 — Mathematics",
    sectionLabel: "B",
    startsAt: "2026-10-08T04:00:00.000Z",
  }),
  item({
    id: "20000000-0000-4000-8000-000000000006",
    title: "Draft CS",
    status: "DRAFT",
    studentVisibleAt: null,
    startsAt: "2026-10-10T04:00:00.000Z",
  }),
];

describe("Assessment security matrix", () => {
  it("FSEC-01 matrix matches lifecycle for every staff action", () => {
    expect(lifecycleRolesMatchSecurityMatrix()).toBe(true);
    expect(canAssessmentCapability("FACULTY", "CANCEL")).toBe(false);
    expect(canAssessmentCapability("FACULTY", "DELETE")).toBe(false);
    expect(canAssessmentCapability("STUDENT", "CREATE")).toBe(false);
    expect(canAssessmentCapability("STUDENT", "REPORTS")).toBe(false);
    expect(canAssessmentCapability("ACADEMIC_ADMIN", "REPORTS")).toBe(true);
    expect(canAssessmentCapability("FACULTY_COORDINATOR", "EXPORT_CSV")).toBe(true);
    expect(canAssessmentCapability("FACULTY", "EXPORT_CSV")).toBe(false);
    expect(assessmentPermissionsFor("STUDENT").scope).toBe("STUDENT_ENROLMENT");
    expect(ASSESSMENT_SECURITY_MATRIX.every((row) => row.delete === false)).toBe(true);
  });

  it("FSEC-02 Delete is never an available mutation", () => {
    for (const status of ACADEMIC_ASSESSMENT_STATUSES) {
      for (const role of ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"] as const) {
        expect(availableAssessmentMutations(status, role).join(" ")).not.toMatch(/DELETE/i);
      }
    }
  });

  it("FSEC-03 action tampering: Faculty cancel and Student schedule are denied", () => {
    expect(availableAssessmentMutations("SCHEDULED", "FACULTY")).not.toContain("CANCEL");
    expect(availableAssessmentMutations("DRAFT", "FACULTY")).not.toContain("CANCEL");
    expect(parseAssessmentDialogAction("cancel")).toBe("CANCEL");
    // Students are outside the staff action matrix entirely.
    expect(canAccessAssessmentReports("STUDENT")).toBe(false);
    expect(canExportAssessmentReports("STUDENT")).toBe(false);
  });

  it("FSEC-04 completed/cancelled cannot be edited or rescheduled", () => {
    expect(canTransitionAcademicAssessment("COMPLETED", "SCHEDULED")).toBe(false);
    expect(canTransitionAcademicAssessment("CANCELLED", "SCHEDULED")).toBe(false);
    expect(canTransitionAcademicAssessment("DRAFT", "COMPLETED")).toBe(false);
    expect(ACADEMIC_ASSESSMENT_ACTION_RULES.RESCHEDULE.from).toEqual(["SCHEDULED"]);
    expect(availableAssessmentMutations("COMPLETED", "ACADEMIC_ADMIN")).toEqual([]);
    expect(availableAssessmentMutations("CANCELLED", "FACULTY_COORDINATOR")).toEqual([]);
  });

  it("FSEC-05 canonical statuses only — no OVERDUE / PUBLISHED stored", () => {
    expect([...ACADEMIC_ASSESSMENT_STATUSES]).toEqual(["DRAFT", "SCHEDULED", "COMPLETED", "CANCELLED"]);
  });
});

describe("Student visibility final QA", () => {
  const viewer = {
    institution_id: "00000000-0000-4000-8000-000000000001",
    programme_id: "10000000-0000-4000-8000-000000000001",
    batch_id: "10000000-0000-4000-8000-000000000002",
    semester_id: "10000000-0000-4000-8000-000000000003",
    section_id: "10000000-0000-4000-8000-00000000000a",
    enrolment_status: "ACTIVE" as const,
    student_profile_status: "ACTIVE" as const,
  };

  function record(overrides: Record<string, unknown> = {}) {
    return {
      institution_id: viewer.institution_id,
      programme_id: viewer.programme_id,
      batch_id: viewer.batch_id,
      semester_id: viewer.semester_id,
      section_id: viewer.section_id,
      status: "SCHEDULED" as const,
      student_visible_at: "2026-10-01T00:00:00.000Z" as string | null,
      ...overrides,
    } as {
      institution_id: string;
      programme_id: string;
      batch_id: string;
      semester_id: string;
      section_id: string;
      status: "DRAFT" | "SCHEDULED" | "COMPLETED" | "CANCELLED";
      student_visible_at: string | null;
    };
  }

  it("FVIS-01 DRAFT hidden; SCHEDULED/COMPLETED visible; cancel history contract", () => {
    expect(isAcademicAssessmentShownToStudents(record({ status: "DRAFT", student_visible_at: null }))).toBe(
      false,
    );
    expect(isAcademicAssessmentVisibleToStudent(record({ status: "SCHEDULED" }), viewer)).toBe(true);
    expect(isAcademicAssessmentVisibleToStudent(record({ status: "COMPLETED" }), viewer)).toBe(true);
    expect(
      isAcademicAssessmentVisibleToStudent(
        record({ status: "CANCELLED", student_visible_at: null }),
        viewer,
      ),
    ).toBe(false);
    expect(isAcademicAssessmentVisibleToStudent(record({ status: "CANCELLED" }), viewer)).toBe(true);
  });

  it("FVIS-02 CLOSED enrolment and wrong section never see assessments", () => {
    expect(
      isAcademicAssessmentVisibleToStudent(record(), { ...viewer, enrolment_status: "CLOSED" }),
    ).toBe(false);
    expect(
      isAcademicAssessmentVisibleToStudent(record(), {
        ...viewer,
        section_id: "10000000-0000-4000-8000-00000000000b",
      }),
    ).toBe(false);
  });

  it("FVIS-03 first schedule sets student_visible_at; draft cancel keeps it null", () => {
    expect(nextStudentVisibleAt("SCHEDULE", null, "2026-10-01T00:00:00.000Z")).toBe(
      "2026-10-01T00:00:00.000Z",
    );
    expect(nextStudentVisibleAt("SCHEDULE", "2026-10-01T00:00:00.000Z", "2026-10-05T00:00:00.000Z")).toBe(
      "2026-10-01T00:00:00.000Z",
    );
    expect(nextStudentVisibleAt("CANCEL", null, "2026-10-01T00:00:00.000Z")).toBeNull();
  });
});

describe("Assessment reports", () => {
  it("FRPT-01 Admin metrics and kinds include Completion Pending without Marks", () => {
    const filters = { ...emptyAssessmentReportFilters("ACADEMIC_ADMIN"), kind: "overview" as const };
    const report = buildAssessmentReportViewModel({
      role: "ACADEMIC_ADMIN",
      items: SCOPED,
      filters,
      nowIso: NOW,
      timeZone: TZ,
    });
    const cards = assessmentReportMetricCards(report.metrics, "ACADEMIC_ADMIN");
    expect(cards.map((c) => c.label)).toEqual([
      "Total",
      "Draft",
      "Scheduled",
      "Completion Pending",
      "Completed",
      "Cancelled",
    ]);
    expect(report.metrics.completionPending).toBe(1);
    expect(report.canExport).toBe(true);
    expect(assessmentReportCopyIsMarksFree(cards.map((c) => c.label).join(" "))).toBe(true);
  });

  it("FRPT-02 Faculty report kinds and metrics stay personal — no Export CSV", () => {
    expect(parseAssessmentReportKind("overview", "FACULTY")).toBe("upcoming");
    expect(parseAssessmentReportKind("completion_pending", "FACULTY")).toBe("completion_pending");
    const report = buildAssessmentReportViewModel({
      role: "FACULTY",
      items: SCOPED.filter((i) => i.sectionLabel === "A"),
      filters: { ...emptyAssessmentReportFilters("FACULTY"), kind: "upcoming" },
      nowIso: NOW,
      timeZone: TZ,
    });
    expect(report.canExport).toBe(false);
    expect(assessmentReportMetricCards(report.metrics, "FACULTY").map((c) => c.label)).toContain(
      "My Assessments",
    );
    expect(assessmentReportsPath("FACULTY")).toBe(FACULTY_ASSESSMENT_REPORTS_PATH);
  });

  it("FRPT-03 Coordinator can access reports; Student cannot", () => {
    expect(canAccessAssessmentReports("FACULTY_COORDINATOR")).toBe(true);
    expect(assessmentReportsPath("FACULTY_COORDINATOR")).toBe(COORDINATOR_ASSESSMENT_REPORTS_PATH);
    expect(canAccessAssessmentReports("STUDENT")).toBe(false);
  });

  it("FRPT-04 report filters: upcoming, pending, cancelled, by_subject, date range", () => {
    const base = emptyAssessmentReportFilters("ACADEMIC_ADMIN");
    expect(
      filterAssessmentReportItems(SCOPED, { ...base, kind: "upcoming" }, NOW, TZ).map((i) => i.title),
    ).toEqual(["Upcoming CS", "Math Quiz"]);
    expect(
      filterAssessmentReportItems(SCOPED, { ...base, kind: "completion_pending" }, NOW, TZ).map(
        (i) => i.title,
      ),
    ).toEqual(["Past Due CS"]);
    expect(
      filterAssessmentReportItems(SCOPED, { ...base, kind: "cancelled" }, NOW, TZ).map((i) => i.title),
    ).toEqual(["Cancelled CS"]);

    const bySubject = buildAssessmentReportViewModel({
      role: "ACADEMIC_ADMIN",
      items: SCOPED,
      filters: { ...base, kind: "by_subject" },
      nowIso: NOW,
      timeZone: TZ,
    });
    expect(bySubject.groups.map((g) => g.label).sort()).toEqual([
      "CS101 — Programming",
      "MA101 — Mathematics",
    ]);

    const ranged = filterAssessmentReportItems(
      SCOPED,
      { ...base, kind: "activity", fromDate: "2026-10-06", toDate: "2026-10-09" },
      NOW,
      TZ,
    );
    expect(ranged.map((i) => i.title).sort()).toEqual(["Math Quiz", "Upcoming CS"]);
  });

  it("FRPT-05 CSV transform has operational columns, no UUIDs or Marks vocabulary", () => {
    const csv = assessmentReportRowsToCsv(SCOPED.slice(0, 2), TZ);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Assessment,Type,Subject,Programme,Batch,Semester,Section,Start,End,Maximum Marks,Status");
    expect(csv).toContain("Upcoming CS");
    expect(csv).toContain("Past Due CS");
    expect(csv).not.toMatch(UUID_RE);
    // maximum marks column is allowed; Marks/result vocabulary is not
    expect(csv.toLowerCase()).not.toMatch(/\b(gpa|cgpa|grade|pass\/fail|marks obtained|score)\b/);
    expect(assessmentReportExportQuery({ ...emptyAssessmentReportFilters("ACADEMIC_ADMIN"), kind: "cancelled" })).toContain(
      "kind=cancelled",
    );
  });

  it("FRPT-06 faculty scoped rows reject out-of-assignment subjects/sections", () => {
    const allowedSubjects = new Set(["CS101 — Programming"]);
    const allowedSections = new Set(["A"]);
    expect(facultyReportItemsStayInAssignmentScope(SCOPED.slice(0, 4), allowedSubjects, allowedSections)).toBe(
      true,
    );
    expect(facultyReportItemsStayInAssignmentScope(SCOPED, allowedSubjects, allowedSections)).toBe(false);
  });

  it("FRPT-07 URL kind/status parse safely; scope params do not invent access", () => {
    const { filters } = parseAssessmentReportFilters(
      {
        kind: "completion_pending",
        institutionId: "00000000-0000-4000-8000-999999999999",
        status: "SCHEDULED",
      },
      "ACADEMIC_ADMIN",
    );
    expect(filters.kind).toBe("completion_pending");
    expect(filters.status).toBe("SCHEDULED");
    // institutionId is not a report filter key
    expect("institutionId" in filters).toBe(false);
  });

  it("FRPT-08 reports workspace renders metrics and empty persistence safely", () => {
    const report = buildAssessmentReportViewModel({
      role: "ACADEMIC_ADMIN",
      items: [],
      filters: emptyAssessmentReportFilters("ACADEMIC_ADMIN"),
      nowIso: NOW,
      timeZone: TZ,
    });
    const html = render(
      createElement(AssessmentReportsWorkspace, {
        role: "ACADEMIC_ADMIN",
        configured: true,
        loadError: null,
        persistence: "UNAVAILABLE",
        report,
        scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
        timeZone: TZ,
      }),
    );
    expect(html).toContain("Assessment reports will appear once Assessment records are available.");
    expect(html).toContain('data-export-ready="false"');
    expect(html).not.toMatch(MARKS_RE);
    expect(html).toContain('data-report-kind="overview"');
  });

  it("FRPT-09 list view links to reports; student has no reports route", () => {
    const list: AssessmentListResult = {
      persistence: "UNAVAILABLE",
      items: [],
      summary: { ...EMPTY_ASSESSMENT_SUMMARY },
      total: 0,
      page: 1,
      pageCount: 1,
    };
    const html = render(
      createElement(AssessmentListView, {
        role: "ACADEMIC_ADMIN",
        basePath: "/academics/admin/assessments",
        configured: true,
        loadError: null,
        filters: EMPTY_ASSESSMENT_FILTERS,
        filterError: null,
        list,
        scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
        timeZone: TZ,
      }),
    );
    expect(html).toContain('data-nav="assessment-reports"');
    expect(html).toContain(ADMIN_ASSESSMENT_REPORTS_PATH);
    expect(existsSync(path.resolve(process.cwd(), "src/app/(protected)/student/assessments/reports"))).toBe(
      false,
    );
  });

  it("FRPT-10 report routes use role guards", () => {
    expect(read("src/app/(protected)/academics/admin/assessments/reports/page.tsx")).toContain(
      'guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"])',
    );
    expect(read("src/app/(protected)/coordinator/assessments/reports/page.tsx")).toContain(
      'guardRoleRoute(["FACULTY_COORDINATOR"])',
    );
    expect(read("src/app/(protected)/faculty/assessments/reports/page.tsx")).toContain(
      'guardRoleRoute(["FACULTY"])',
    );
  });
});

describe("End-to-end workflow contracts", () => {
  it("FWF-01 Admin create→schedule→reschedule→complete transitions", () => {
    expect(canTransitionAcademicAssessment("DRAFT", "SCHEDULED")).toBe(true);
    expect(canTransitionAcademicAssessment("SCHEDULED", "SCHEDULED")).toBe(true);
    expect(canTransitionAcademicAssessment("SCHEDULED", "COMPLETED")).toBe(true);
    expect(availableAssessmentMutations("DRAFT", "ACADEMIC_ADMIN")).toEqual(
      expect.arrayContaining(["SCHEDULE", "CANCEL"]),
    );
    expect(availableAssessmentMutations("SCHEDULED", "ACADEMIC_ADMIN")).toEqual(
      expect.arrayContaining(["RESCHEDULE", "COMPLETE", "CANCEL"]),
    );
  });

  it("FWF-02 Faculty create→schedule→reschedule→complete without cancel", () => {
    expect(availableAssessmentMutations("DRAFT", "FACULTY")).toEqual(["UPDATE_DRAFT", "SCHEDULE"]);
    expect(availableAssessmentMutations("SCHEDULED", "FACULTY")).toEqual(["RESCHEDULE", "COMPLETE"]);
  });

  it("FWF-03 Coordinator may cancel; visible vs hidden cancel for students", () => {
    expect(availableAssessmentMutations("DRAFT", "FACULTY_COORDINATOR")).toContain("CANCEL");
    expect(availableAssessmentMutations("SCHEDULED", "FACULTY_COORDINATOR")).toContain("CANCEL");
    expect(isAcademicAssessmentShownToStudents({ status: "CANCELLED", student_visible_at: null })).toBe(
      false,
    );
    expect(
      isAcademicAssessmentShownToStudents({
        status: "CANCELLED",
        student_visible_at: "2026-10-01T00:00:00.000Z",
      }),
    ).toBe(true);
  });

  it("FWF-04 notification intents for schedule/reschedule/cancel; no fake delivery", () => {
    const scope = {
      institutionId: "00000000-0000-4000-8000-000000000001",
      programmeId: "10000000-0000-4000-8000-000000000001",
      batchId: "10000000-0000-4000-8000-000000000002",
      semesterId: "10000000-0000-4000-8000-000000000003",
      sectionId: "10000000-0000-4000-8000-00000000000a",
    };
    const scheduled = buildAssessmentNotificationIntent({
      action: "SCHEDULE",
      assessmentTitle: "Unit Test",
      subjectLabel: "CS101",
      sectionLabel: "A",
      scheduleLabel: "6 Oct",
      scope,
    });
    expect(scheduled?.payload.eventKey).toBe("ASSESSMENT_CREATED");
    expect(scheduled?.recipients.students.requireActiveEnrolment).toBe(true);
    expect(renderAssessmentNotificationPayload({
      intent: "CANCELLED",
      assessmentTitle: "Unit Test",
      subjectLabel: "CS101",
      sectionLabel: "A",
    }).body).not.toMatch(UUID_RE);
    expect(
      buildAssessmentNotificationIntent({
        action: "COMPLETE",
        assessmentTitle: "Unit Test",
        subjectLabel: "CS101",
        sectionLabel: "A",
        scope,
      }),
    ).toBeNull();
  });

  it("FWF-05 timetable overlap remains warning-only", () => {
    const warnings = warnAssessmentTimetableOverlap(
      {
        sectionId: "10000000-0000-4000-8000-00000000000a",
        civilDate: "2026-10-06",
        startTime: "09:00",
        endTime: "10:00",
      },
      [
        {
          sectionId: "10000000-0000-4000-8000-00000000000a",
          civilDate: "2026-10-06",
          startTime: "09:30",
          endTime: "10:30",
        },
      ],
    );
    expect(warnings[0]?.severity).toBe("WARNING");
    expect(warnings[0]?.message).toMatch(/still save/);
  });
});

describe("UI consistency / a11y / responsive source QA", () => {
  it("FUI-01 report and list surfaces expose labelled navigation and table captions", () => {
    const report = buildAssessmentReportViewModel({
      role: "FACULTY",
      items: SCOPED.filter((i) => i.sectionLabel === "A" && i.status === "SCHEDULED"),
      filters: { ...emptyAssessmentReportFilters("FACULTY"), kind: "upcoming" },
      nowIso: NOW,
      timeZone: TZ,
    });
    const html = render(
      createElement(AssessmentReportsWorkspace, {
        role: "FACULTY",
        configured: true,
        loadError: null,
        persistence: "READY",
        report,
        scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
        timeZone: TZ,
      }),
    );
    expect(html).toContain('aria-label="Assessment report kinds"');
    expect(html).toContain("<caption");
    expect(html).toContain('scope="col"');
    expect(html).not.toContain("Export CSV");
    expect(html).not.toMatch(MARKS_RE);
  });

  it("FUI-02 responsive table wrappers and no SQL/stack leakage in Assessment sources", () => {
    const files = [
      "src/lib/academic/assessment-reports.ts",
      "src/components/academic-assessments/assessment-reports-workspace.tsx",
      "src/server/services/academic-assessments/reports-workspace.ts",
      "src/lib/academic/assessment-security-matrix.ts",
    ];
    for (const file of files) {
      const src = read(file)
        // Ignore the Marks-free helper body itself when scanning for forbidden tokens.
        .replace(/export function assessmentReportCopyIsMarksFree[\s\S]*?^}/m, "");
      expect(src).not.toMatch(/localStorage|sessionStorage/);
      expect(src.toLowerCase()).not.toMatch(/\b(gpa|cgpa|pass\/fail|marks_obtained|marks obtained)\b/);
      expect(src).not.toMatch(/postgres|supabase\.auth\.|stack trace|SQLSTATE/i);
      expect(src).not.toMatch(/\bdeleteAssessment\b/i);
    }
    expect(read("src/components/academic-assessments/assessment-reports-workspace.tsx")).toContain(
      "academic-table-wrap",
    );
    expect(read("src/components/academic-assessments/assessment-views.tsx")).toContain(
      "assessmentReportsPath",
    );
  });

  it("FUI-03 safe empty and error states for reports", () => {
    const report = buildAssessmentReportViewModel({
      role: "ACADEMIC_ADMIN",
      items: [],
      filters: emptyAssessmentReportFilters("ACADEMIC_ADMIN"),
      nowIso: NOW,
      timeZone: TZ,
    });
    const errored = render(
      createElement(AssessmentReportsWorkspace, {
        role: "ACADEMIC_ADMIN",
        configured: true,
        loadError: "Assessment reports could not be loaded.",
        persistence: "UNAVAILABLE",
        report,
        scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
        timeZone: TZ,
      }),
    );
    expect(errored).toContain("Assessment reports could not be loaded.");
    expect(errored).not.toMatch(/supabase|SQLSTATE|stack/i);
  });
});

describe("No Marks final scan", () => {
  it("FMRK-01 Assessment Phase F sources forbid Marks vocabulary", () => {
    const roots = [
      "src/components/academic-assessments/assessment-reports-workspace.tsx",
      "src/app/(protected)/academics/admin/assessments/reports/page.tsx",
      "src/app/(protected)/coordinator/assessments/reports/page.tsx",
      "src/app/(protected)/faculty/assessments/reports/page.tsx",
      "src/lib/academic/assessment-security-matrix.ts",
    ];
    for (const file of roots) {
      expect(read(file)).not.toMatch(MARKS_RE);
    }
    expect(
      assessmentReportCopyIsMarksFree("Total Draft Scheduled Completion Pending Completed Cancelled"),
    ).toBe(true);
    expect(assessmentReportCopyIsMarksFree("Student GPA and pass/fail")).toBe(false);
  });
});
