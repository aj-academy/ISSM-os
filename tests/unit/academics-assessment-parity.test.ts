import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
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

import { AcademicAssessmentCenterWorkspace } from "@/components/academic-assessments/academic-assessment-center-workspace";
import { StudentAssessmentCenterWorkspace } from "@/components/academic-assessments/student-assessment-center-workspace";
import { EMPTY_ASSESSMENT_SCOPE_OPTIONS } from "@/lib/academic/assessment-form";
import { ADMIN_ASSESSMENTS_PATH, EMPTY_ASSESSMENT_FILTERS } from "@/lib/academic/assessment-ui";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics Assessment Center Admissions parity", () => {
  it("reuses Admissions Assessment Center UI primitives without coupling to Admissions applicants", () => {
    const src = read("src/components/academic-assessments/academic-assessment-center-workspace.tsx");
    expect(src).toContain('from "@/components/admissions/ui"');
    expect(src).toContain("AdmissionsTabs");
    expect(src).toContain("AdmissionsStatCard");
    expect(src).toContain("AdmissionsSectionCard");
    expect(src).toContain("AdmissionsStatusBadge");
    expect(src).toContain("AdmissionsEmptyState");
    expect(src).toContain("IssmDataTable");
    expect(src).not.toContain("admission_applications");
    expect(src).not.toContain("met_tests");
  });

  it("renders Overview, Library, Create, Scheduled, Results, and Reports tabs", () => {
    const html = renderToStaticMarkup(
      createElement(AcademicAssessmentCenterWorkspace, {
        role: "ACADEMIC_ADMIN",
        basePath: ADMIN_ASSESSMENTS_PATH,
        filters: EMPTY_ASSESSMENT_FILTERS,
        filterError: null,
        list: {
          persistence: "READY",
          items: [
            {
              id: "10000000-0000-4000-8000-000000000001",
              title: "Mid Term",
              assessmentType: "MODEL_EXAM",
              status: "COMPLETED",
              subjectLabel: "FIN101 — Corporate Finance",
              programmeLabel: "MBA — PGDM",
              batchLabel: "2026",
              semesterLabel: "Semester 1",
              sectionLabel: "A",
              startsAt: "2026-12-01T09:00:00.000Z",
              endsAt: null,
              maximumMarks: 100,
              studentVisibleAt: "2026-11-28T09:00:00.000Z",
              marksStatus: "LOCKED",
              resultsPublishedAt: "2026-12-02T10:00:00.000Z",
            },
          ],
          summary: {
            total: 1,
            draft: 0,
            scheduled: 0,
            upcoming: 0,
            completionPending: 0,
            completed: 1,
            cancelled: 0,
          },
          total: 1,
          page: 1,
          pageCount: 1,
        },
        scopeOptions: EMPTY_ASSESSMENT_SCOPE_OPTIONS,
        timeZone: "Asia/Kolkata",
        canCreate: true,
        nowIso: "2026-12-03T12:00:00.000Z",
      }),
    );

    for (const tab of ["Overview", "Library", "Create", "Scheduled", "Results", "Reports"]) {
      expect(html).toContain(tab);
    }
    expect(html).toContain("Total assessments");
    expect(html).toContain("Results published");
  });

  it("student center hides DRAFT items and never exposes create controls", () => {
    const html = renderToStaticMarkup(
      createElement(StudentAssessmentCenterWorkspace, {
        enrolment: {
          institutionId: "inst-1",
          programmeId: "p1",
          batchId: "b1",
          semesterId: "sem1",
          sectionId: "sec1",
          programmeLabel: "MBA",
          batchLabel: "2026",
          semesterLabel: "Semester 1",
          sectionLabel: "A",
        },
        summary: { upcoming: 1, completed: 1, cancelled: 0 },
        items: [
          {
            id: "draft-1",
            title: "Secret Draft Paper",
            assessmentType: "INTERNAL_TEST",
            status: "DRAFT",
            subjectId: "s1",
            subjectLabel: "FIN101",
            startsAt: "2026-12-10T09:00:00.000Z",
            endsAt: null,
            maximumMarks: 50,
            hasInstructions: false,
            resultsPublishedAt: null,
          },
          {
            id: "sched-1",
            title: "Scheduled Quiz",
            assessmentType: "QUIZ",
            status: "SCHEDULED",
            subjectId: "s1",
            subjectLabel: "FIN101",
            startsAt: "2026-12-05T09:00:00.000Z",
            endsAt: null,
            maximumMarks: 20,
            hasInstructions: true,
            resultsPublishedAt: null,
          },
        ],
        subjects: [{ id: "s1", label: "FIN101" }],
        timeZone: "Asia/Kolkata",
      }),
    );

    expect(html).not.toContain("Secret Draft Paper");
    expect(html).not.toContain("Create Assessment");
    expect(html).toContain("Upcoming assessments");
    expect(html).toContain("Published results");
  });
});

