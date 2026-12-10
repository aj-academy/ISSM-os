import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("@/server/actions/academic-action-modals", () => ({
  loadAssessmentDetailModalAction: vi.fn(async () => ({ ok: false, message: "mocked" })),
}));
vi.mock("@/server/actions/academic-assessments", () => ({
  scheduleAcademicAssessmentAction: vi.fn(),
  completeAcademicAssessmentAction: vi.fn(),
  cancelAcademicAssessmentAction: vi.fn(),
  rescheduleAcademicAssessmentAction: vi.fn(),
}));

import { AcademicAssessmentForm } from "@/components/academic-assessments/academic-assessment-form";
import { AssessmentActions } from "@/components/academic-assessments/assessment-actions";
import { AssessmentDetails } from "@/components/academic-assessments/assessment-details";
import { AssessmentFilters } from "@/components/academic-assessments/assessment-filters";
import {
  AssessmentEmptyState,
  AssessmentListSkeleton,
} from "@/components/academic-assessments/assessment-states";
import { AssessmentStatusBadge } from "@/components/academic-assessments/assessment-status-badge";
import { AssessmentSummaryCards } from "@/components/academic-assessments/assessment-summary-cards";
import { AcademicAssessmentTable } from "@/components/academic-assessments/assessment-table";
import {
  coordinatorNavLinks,
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";
import type { AssessmentScopeOptions } from "@/lib/academic/assessment-form";
import {
  ADMIN_ASSESSMENTS_PATH,
  COORDINATOR_ASSESSMENTS_PATH,
  EMPTY_ASSESSMENT_FILTERS,
  type AssessmentDetail,
  type AssessmentListItem,
} from "@/lib/academic/assessment-ui";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import type { AcademicAssessmentStatus } from "@/types/academic-assessments";

const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);
const TZ = "Asia/Kolkata";
const IDS = {
  programme: "10000000-0000-4000-8000-000000000001",
  batch: "10000000-0000-4000-8000-000000000002",
  semester: "10000000-0000-4000-8000-000000000003",
  section: "10000000-0000-4000-8000-000000000004",
  subject: "10000000-0000-4000-8000-000000000005",
};

function item(status: AcademicAssessmentStatus, n: number): AssessmentListItem {
  return {
    id: `20000000-0000-4000-8000-00000000000${n}`,
    title: `${status} assessment`,
    assessmentType: "MODEL_EXAM",
    status,
    subjectLabel: "CS101 — Programming",
    programmeLabel: "BCA — Computer Applications",
    batchLabel: "2025",
    semesterLabel: "Semester 1",
    sectionLabel: "A",
    startsAt: "2026-10-05T04:00:00.000Z",
    endsAt: null,
    maximumMarks: 50,
    studentVisibleAt: status === "DRAFT" ? null : "2026-10-01T00:00:00.000Z",
  };
}

function detail(status: AcademicAssessmentStatus, overrides: Partial<AssessmentDetail> = {}): AssessmentDetail {
  return {
    ...item(status, 1),
    programmeId: IDS.programme,
    batchId: IDS.batch,
    semesterId: IDS.semester,
    sectionId: IDS.section,
    subjectId: IDS.subject,
    instructions: "Closed book.",
    cancellationReason: null,
    createdByLabel: "Dr. Rao",
    createdAt: "2026-09-28T04:00:00.000Z",
    updatedAt: "2026-09-28T05:00:00.000Z",
    ...overrides,
  };
}

const OPTIONS: AssessmentScopeOptions = {
  programmes: [{ id: IDS.programme, label: "BCA — Computer Applications" }],
  batches: [{ id: IDS.batch, label: "2025", programmeId: IDS.programme }],
  semesters: [{ id: IDS.semester, label: "Semester 1", programmeId: IDS.programme }],
  sections: [{ id: IDS.section, label: "A", batchId: IDS.batch, semesterId: IDS.semester }],
  subjects: [{ id: IDS.subject, label: "CS101 — Programming", programmeId: IDS.programme, semesterId: IDS.semester }],
};

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function visibleText(html: string) {
  return html.replace(/<[^>]+>/g, " ");
}

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Assessments navigation", () => {
  it("ANAV-01 Admin nav has Assessments with an icon", () => {
    const link = academicsAdminNavLinks.find((l) => l.key === "assessments");
    expect(link).toMatchObject({ label: "Assessments", href: "/academics/admin/assessments" });
    expect(link?.icon).toBeTruthy();
    expect(resolveSidebarLinks("Admin", "ACADEMICS").some((l) => l.key === "assessments")).toBe(true);
  });

  it("ANAV-02 Coordinator nav has Assessments with an icon", () => {
    const link = coordinatorNavLinks.find((l) => l.key === "assessments");
    expect(link).toMatchObject({ label: "Assessments", href: "/academics/coordinator/assessments" });
    expect(link?.icon).toBeTruthy();
    expect(link?.icon).not.toBe("•");
    expect(
      resolveSidebarLinks("Faculty Coordinator", "ACADEMICS").some((l) => l.key === "assessments"),
    ).toBe(true);
  });

  it("ANAV-03 Student nav has Assessments right after My Attendance", () => {
    const index = studentNavLinks.findIndex((l) => l.key === "assessments");
    expect(studentNavLinks[index]).toMatchObject({
      label: "Assessments",
      href: "/academics/student/assessments",
    });
    expect(studentNavLinks[index]?.icon).toBeTruthy();
    expect(studentNavLinks[index - 1]?.key).toBe("attendance");
    expect(resolveSidebarLinks("Student", "ACADEMICS").some((l) => l.key === "assessments")).toBe(true);
  });

  it("ANAV-04 Faculty nav has Assessments with an icon", () => {
    const link = facultyNavLinks.find((l) => l.key === "assessments");
    expect(link).toMatchObject({ label: "Assessments", href: "/academics/faculty/assessments" });
    expect(link?.icon).toBeTruthy();
  });
});

describe("Status badge", () => {
  it.each([
    ["DRAFT", "Draft"],
    ["SCHEDULED", "Scheduled"],
    ["COMPLETED", "Completed"],
    ["CANCELLED", "Cancelled"],
  ] as const)("AUIR-01 renders %s as %s", (status, label) => {
    const html = render(createElement(AssessmentStatusBadge, { status }));
    expect(html).toContain(`data-status="${status}"`);
    expect(html).toContain(`>${label}<`);
  });
});

describe("Assessment list", () => {
  const items = [item("DRAFT", 1), item("SCHEDULED", 2), item("COMPLETED", 3), item("CANCELLED", 4)];
  const html = render(
    createElement(AcademicAssessmentTable, {
      items,
      basePath: ADMIN_ASSESSMENTS_PATH,
      role: "ACADEMIC_ADMIN",
      timeZone: TZ,
    }),
  );

  it("AUIR-02 renders every required column", () => {
    for (const header of [
      "Assessment",
      "Type",
      "Subject",
      "Programme",
      "Batch",
      "Semester",
      "Section",
      "Start",
      "Maximum Marks",
      "Status",
      "Actions",
    ]) {
      expect(html).toContain(`>${header}</th>`);
    }
    expect(html).toContain("academic-table");
    expect(html).toContain("academic-col-actions");
  });

  it("AUIR-03 shows friendly values and never exposes UUIDs as text", () => {
    expect(html).toContain("Model Exam");
    expect(html).toContain("CS101 — Programming");
    expect(html).toContain("BCA — Computer Applications");
    expect(html).toContain("05/10/26");
    expect(visibleText(html)).not.toMatch(UUID_RE);
  });

  function rowActions(status: AcademicAssessmentStatus) {
    const row = html.match(new RegExp(`<tr data-assessment-status="${status}">([\\s\\S]*?)</tr>`))?.[1] ?? "";
    return [...row.matchAll(/data-action="([A-Z_]+)"/g)].map((m) => m[1]);
  }

  it("AUIR-04 DRAFT row actions", () => {
    expect(rowActions("DRAFT")).toEqual(["VIEW", "UPDATE_DRAFT", "SCHEDULE", "CANCEL"]);
  });

  it("AUIR-05 SCHEDULED row actions", () => {
    expect(rowActions("SCHEDULED")).toEqual(["VIEW", "RESCHEDULE", "COMPLETE", "CANCEL"]);
  });

  it("AUIR-06 COMPLETED and CANCELLED rows are view-only", () => {
    expect(rowActions("COMPLETED")).toEqual(["VIEW"]);
    expect(rowActions("CANCELLED")).toEqual(["VIEW"]);
  });

  it("AUIR-07 no Delete action anywhere in the list", () => {
    expect(visibleText(html)).not.toMatch(/\bdelete\b/i);
    expect(html).not.toMatch(/data-action="DELETE"/);
  });

  it("AUIR-08 summary cards render operational metrics including Completion Pending", () => {
    const cards = render(
      createElement(AssessmentSummaryCards, {
        summary: {
          total: 4,
          draft: 1,
          scheduled: 2,
          upcoming: 1,
          completionPending: 1,
          completed: 1,
          cancelled: 1,
        },
      }),
    );
    for (const label of [
      "Total Assessments",
      "Draft",
      "Upcoming",
      "Completion Pending",
      "Completed",
      "Cancelled",
    ]) {
      expect(cards).toContain(label);
    }
  });
});

describe("Filters", () => {
  const html = render(
    createElement(AssessmentFilters, {
      basePath: ADMIN_ASSESSMENTS_PATH,
      filters: { ...EMPTY_ASSESSMENT_FILTERS, programmeId: IDS.programme },
      options: OPTIONS,
    }),
  );

  it("AUIR-09 renders every required filter plus Clear Filters", () => {
    for (const label of [
      "Search",
      "Status",
      "Assessment Type",
      "Programme",
      "Batch",
      "Semester",
      "Section",
      "Subject",
      "From",
      "To",
    ]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("Clear Filters");
    expect(html).toContain('role="search"');
  });

  it("AUIR-10 type filter lists exactly the approved types", () => {
    const typeSelect = html.match(/<select name="type"[\s\S]*?<\/select>/)?.[0] ?? "";
    const labels = [...typeSelect.matchAll(/<option value="[A-Z_]+"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(labels).toEqual([
      "Internal Test",
      "Assignment",
      "Quiz",
      "Practical",
      "Project",
      "Model Exam",
      "Semester Exam",
    ]);
  });
});

describe("Create form", () => {
  const html = render(
    createElement(AcademicAssessmentForm, {
      mode: "create",
      basePath: ADMIN_ASSESSMENTS_PATH,
      cancelHref: ADMIN_ASSESSMENTS_PATH,
      scopeOptions: OPTIONS,
      timeZone: TZ,
    }),
  );

  it("AUIR-11 renders all fields with attached labels", () => {
    for (const label of [
      "Title",
      "Assessment Type",
      "Programme",
      "Batch",
      "Semester",
      "Section",
      "Subject",
      "Start Date",
      "Start Time",
      "End Date",
      "End Time",
      "Maximum Marks",
      "Instructions",
    ]) {
      expect(html).toContain(`>${label}<`);
    }
    const labelFor = [...html.matchAll(/<label for="([^"]+)"/g)].map((m) => m[1]);
    for (const id of labelFor) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("AUIR-12 offers Save Draft and Save & Schedule, disabled while unwired", () => {
    expect(html).toContain('data-wiring-state="unwired"');
    expect(html).toMatch(/<button[^>]*value="draft"[^>]*disabled=""[^>]*>Save Draft<\/button>/);
    expect(html).toMatch(/<button[^>]*value="schedule"[^>]*disabled=""[^>]*>Save &amp; Schedule<\/button>/);
    expect(visibleText(html)).not.toMatch(/coming soon/i);
  });

  it("AUIR-13 dependent children are disabled until parents are chosen", () => {
    expect(html).toMatch(/<select name="batchId"[^>]*disabled=""/);
    expect(html).toContain("Select a programme first");
    expect(html).toContain("Select a batch and semester first");
  });

  it("AUIR-14 a wired form enables submit", () => {
    const wired = render(
      createElement(AcademicAssessmentForm, {
        mode: "create",
        basePath: ADMIN_ASSESSMENTS_PATH,
        cancelHref: ADMIN_ASSESSMENTS_PATH,
        scopeOptions: OPTIONS,
        timeZone: TZ,
        onSubmit: async () => ({ ok: true as const, id: "x" }),
      }),
    );
    expect(wired).toContain('data-wiring-state="wired"');
    expect(wired).not.toMatch(/value="draft"[^>]*disabled=""/);
  });
});

describe("Edit draft", () => {
  const html = render(
    createElement(AcademicAssessmentForm, {
      mode: "edit",
      basePath: ADMIN_ASSESSMENTS_PATH,
      cancelHref: `${ADMIN_ASSESSMENTS_PATH}/x`,
      assessment: detail("DRAFT"),
      timeZone: TZ,
    }),
  );

  it("AUIR-15 has no controls to change the academic scope", () => {
    for (const field of ["programmeId", "batchId", "semesterId", "sectionId", "subjectId"]) {
      expect(html).not.toContain(`name="${field}"`);
    }
    expect(html).toContain('data-scope-locked="true"');
    expect(html).toContain("cannot be edited");
  });

  it("AUIR-16 pre-fills editable details in institution time", () => {
    expect(html).toContain('value="DRAFT assessment"');
    expect(html).toContain('value="2026-10-05"');
    expect(html).toContain('value="09:30"');
    expect(html).toContain('value="50"');
    expect(html).not.toContain("Save &amp; Schedule");
  });
});

describe("Status action area", () => {
  function actions(status: AcademicAssessmentStatus, initialDialog: "CANCEL" | "COMPLETE" | "RESCHEDULE" | null = null) {
    return render(
      createElement(AssessmentActions, {
        assessment: detail(status),
        role: "FACULTY_COORDINATOR",
        basePath: COORDINATOR_ASSESSMENTS_PATH,
        timeZone: TZ,
        initialDialog,
      }),
    );
  }
  const actionKeys = (html: string) => [...html.matchAll(/data-action="([A-Z_]+)"/g)].map((m) => m[1]);

  it("AUIR-17 DRAFT offers Edit, Schedule, Cancel", () => {
    expect(actionKeys(actions("DRAFT"))).toEqual(["UPDATE_DRAFT", "SCHEDULE", "CANCEL"]);
  });

  it("AUIR-18 SCHEDULED offers Reschedule, Complete, Cancel", () => {
    expect(actionKeys(actions("SCHEDULED"))).toEqual(["RESCHEDULE", "COMPLETE", "CANCEL"]);
  });

  it("AUIR-19 COMPLETED and CANCELLED render no mutation buttons", () => {
    for (const status of ["COMPLETED", "CANCELLED"] as const) {
      const html = actions(status);
      expect(actionKeys(html)).toEqual([]);
      expect(html).toContain('data-read-only="true"');
      expect(html).not.toContain("<button");
    }
  });

  it("AUIR-20 cancel dialog requires a reason and explains visibility", () => {
    const draft = actions("DRAFT", "CANCEL");
    expect(draft).toMatch(/<textarea[^>]*name="cancellationReason"[^>]*required=""/);
    expect(draft).toContain("Cancellation reason");
    expect(draft).toContain("never scheduled, so it stays hidden from students");
    expect(actions("SCHEDULED", "CANCEL")).toContain("will see this assessment as cancelled");
    expect(draft).toMatch(/data-wiring-state="unwired"[^>]*>Cancel Assessment/);
    expect(visibleText(draft)).not.toMatch(/\bdelete\b/i);
  });

  it("AUIR-21 complete dialog explains read-only and Marks separation", () => {
    const html = actions("SCHEDULED", "COMPLETE");
    expect(html).toContain("assessment definition becomes read-only");
    expect(html).toContain("Next step: enter marks for this assessment in Marks.");
    expect(html).toContain("Open marks entry");
  });

  it("AUIR-22 reschedule dialog shows the current schedule and new fields", () => {
    const html = actions("SCHEDULED", "RESCHEDULE");
    expect(html).toContain("Current schedule");
    expect(html).toContain('data-current-schedule="true"');
    for (const label of ["New Start Date", "New Start Time", "New End Date", "New End Time"]) {
      expect(html).toContain(`>${label}<`);
    }
  });

  it("AUIR-23 a dialog for a disallowed action is not opened", () => {
    expect(actions("COMPLETED", "CANCEL")).not.toContain("Cancellation reason");
  });
});

describe("Detail, empty and loading states", () => {
  it("AUIR-24 detail shows every required field and the cancellation reason", () => {
    const html = render(
      createElement(AssessmentDetails, {
        assessment: detail("CANCELLED", { cancellationReason: "Exam clash" }),
        timeZone: TZ,
      }),
    );
    for (const label of [
      "Type",
      "Status",
      "Subject",
      "Programme",
      "Batch",
      "Semester",
      "Section",
      "Start",
      "End",
      "Maximum Marks",
      "Instructions",
      "Created by",
      "Created at",
      "Updated at",
      "Cancellation reason",
      "Student visibility",
    ]) {
      expect(html).toContain(label);
    }
    expect(html).toContain("Exam clash");
    expect(visibleText(html)).not.toMatch(UUID_RE);
  });

  it("AUIR-25 role-specific empty states", () => {
    const admin = render(
      createElement(AssessmentEmptyState, { role: "ACADEMIC_ADMIN", createHref: `${ADMIN_ASSESSMENTS_PATH}/new` }),
    );
    expect(admin).toContain("No assessments have been created yet.");
    expect(admin).toContain("Create Assessment");
    const coordinator = render(
      createElement(AssessmentEmptyState, {
        role: "FACULTY_COORDINATOR",
        createHref: `${COORDINATOR_ASSESSMENTS_PATH}/new`,
      }),
    );
    expect(coordinator).toContain("No assessments are available for your academic scope.");
  });

  it("AUIR-26 loading skeleton is announced", () => {
    const html = render(createElement(AssessmentListSkeleton));
    expect(html).toContain('role="status"');
     expect(html).toContain('aria-busy="true"'); expect(html).toContain('role="progressbar"'); expect(html).toContain("LOADING 10 %");
  });
});

describe("Routes and scope guards", () => {
  const files = {
    adminList: "src/app/(protected)/academics/admin/assessments/page.tsx",
    adminNew: "src/app/(protected)/academics/admin/assessments/new/page.tsx",
    adminDetail: "src/app/(protected)/academics/admin/assessments/[id]/page.tsx",
    coordList: "src/app/(protected)/coordinator/assessments/page.tsx",
    coordNew: "src/app/(protected)/coordinator/assessments/new/page.tsx",
    coordDetail: "src/app/(protected)/coordinator/assessments/[id]/page.tsx",
  };

  it("AROUTE-01 admin routes use the Academics shell and admin guard", () => {
    const adminLayout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(adminLayout).toContain("DashboardShell");
    expect(adminLayout).toContain("guardRoleRoute");
    for (const file of [files.adminList, files.adminNew, files.adminDetail]) {
      const src = read(file);
      expect(src).not.toContain("DashboardShell");
      expect(src).toContain(
        'guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"])',
      );
    }
  });

  it("AROUTE-02 coordinator routes use the coordinator guard and scoped options", () => {
    const coordLayout = read("src/app/(protected)/coordinator/layout.tsx");
    expect(coordLayout).toContain("DashboardShell");
    expect(coordLayout).toContain('roleLabel="Faculty Coordinator"');
    for (const file of [files.coordList, files.coordNew, files.coordDetail]) {
      const src = read(file);
      expect(src).not.toContain("DashboardShell");
      expect(src).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
    }
    const loader = read("src/server/services/academic-assessments/scope-options.ts");
    expect(loader).toContain("restrictAssessmentScopeOptions");
    expect(loader).toContain("loadCoordinatorScopes");
  });

  it("AROUTE-03 the wired service mutates only through controlled RPCs", () => {
    const service = read("src/server/services/academic-assessments/service.ts");
    expect(service).toContain('rpc("create_academic_assessment"');
    expect(service).toContain('rpc("schedule_academic_assessment"');
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).not.toMatch(/localStorage|sessionStorage/);
    expect(service).toMatch(/ok:\s*true/);
  });

  it("AROUTE-04 no Delete, marks, grades or local storage in Assessment UI code", () => {
    const sources = [
      "src/components/academic-assessments/academic-assessment-form.tsx",
      "src/components/academic-assessments/assessment-actions.tsx",
      "src/components/academic-assessments/assessment-table.tsx",
      "src/components/academic-assessments/assessment-details.tsx",
      "src/components/academic-assessments/assessment-filters.tsx",
      "src/components/academic-assessments/assessment-views.tsx",
      "src/lib/academic/assessment-ui.ts",
      "src/lib/academic/assessment-service-contract.ts",
    ].map(read);
    for (const src of sources) {
      expect(src).not.toMatch(/delete/i);
      expect(src).not.toMatch(/localStorage|sessionStorage/);
      expect(src).not.toMatch(/\b(GPA|CGPA|grade|pass\/fail|marks_obtained|score)\b/i);
      expect(src).not.toMatch(/coming soon/i);
    }
  });
});
