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

import {
  AssessmentCalendarList,
  AssessmentMonthCalendar,
  AssessmentOpsTabs,
} from "@/components/academic-assessments/assessment-calendar";
import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { AssessmentActions } from "@/components/academic-assessments/assessment-actions";
import {
  assessmentInOpsView,
  buildAssessmentMonthGrid,
  filterAssessmentsByOpsView,
  groupAssessmentCalendarByDay,
  parseAssessmentCalendarMode,
  parseAssessmentOpsView,
  toAssessmentCalendarEntry,
} from "@/lib/academic/assessment-calendar";
import {
  buildAssessmentNotificationIntent,
  buildAssessmentNotificationRecipientContract,
  renderAssessmentNotificationPayload,
  shouldNotifyAssessmentOnComplete,
  shouldNotifyAssessmentStudents,
} from "@/lib/academic/assessment-notifications";
import {
  assessmentRelativeDayLabel,
  isCompletionPendingAssessment,
  isUpcomingAssessment,
} from "@/lib/academic/assessment-upcoming";
import { warnAssessmentTimetableOverlap } from "@/lib/academic/assessment-timetable-overlap";
import {
  EMPTY_ASSESSMENT_FILTERS,
  EMPTY_ASSESSMENT_SUMMARY,
  availableAssessmentMutations,
  summarizeAssessments,
  type AssessmentListItem,
} from "@/lib/academic/assessment-ui";
import { facultyAssessmentScopeOptions } from "@/lib/academic/assessment-faculty";
import { EMPTY_ASSESSMENT_SCOPE_OPTIONS } from "@/lib/academic/assessment-form";
import {
  assessmentNotificationEventKeyForAction,
} from "@/lib/notifications/events";
import { assessmentCtaPath, deepLinkForRole } from "@/lib/notifications/cta";
import { templateKeyForEvent } from "@/lib/notifications/templates";
import { ACADEMIC_ASSESSMENT_STATUSES } from "@/types/academic-assessments";
import type { AssessmentListResult } from "@/lib/academic/assessment-service-contract";

const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);
const TZ = "Asia/Kolkata";
/** 2026-10-05 10:30 Asia/Kolkata */
const NOW = "2026-10-05T05:00:00.000Z";
const MARKS_RE = /\b(GPA|CGPA|grade|pass\/fail|marks_obtained|score|percentage|rank)\b/i;

const ID = {
  programme: "10000000-0000-4000-8000-000000000001",
  batch: "10000000-0000-4000-8000-000000000002",
  semester: "10000000-0000-4000-8000-000000000003",
  section: "10000000-0000-4000-8000-00000000000a",
  subject: "10000000-0000-4000-8000-0000000000c1",
};

function item(overrides: Partial<AssessmentListItem> = {}): AssessmentListItem {
  return {
    id: overrides.id ?? "20000000-0000-4000-8000-000000000001",
    title: overrides.title ?? "Unit Test 1",
    assessmentType: overrides.assessmentType ?? "INTERNAL_TEST",
    status: overrides.status ?? "SCHEDULED",
    subjectLabel: overrides.subjectLabel ?? "CS101 — Programming",
    programmeLabel: "BCA — Computer Applications",
    batchLabel: "2025",
    semesterLabel: "Semester 1",
    sectionLabel: overrides.sectionLabel ?? "A",
    startsAt: overrides.startsAt ?? "2026-10-06T04:00:00.000Z",
    endsAt: overrides.endsAt ?? null,
    maximumMarks: 50,
    studentVisibleAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

const SCOPE = {
  institutionId: "00000000-0000-4000-8000-000000000001",
  programmeId: ID.programme,
  batchId: ID.batch,
  semesterId: ID.semester,
  sectionId: ID.section,
  subjectId: ID.subject,
};

describe("Upcoming and completion-pending derivation", () => {
  it("EUP-01 upcoming is SCHEDULED and not yet finished", () => {
    expect(isUpcomingAssessment(item({ startsAt: "2026-10-06T04:00:00.000Z" }), NOW)).toBe(true);
    expect(isUpcomingAssessment(item({ startsAt: "2026-10-04T04:00:00.000Z" }), NOW)).toBe(false);
    expect(
      isUpcomingAssessment(
        item({ startsAt: "2026-10-05T04:30:00.000Z", endsAt: "2026-10-05T06:00:00.000Z" }),
        NOW,
      ),
    ).toBe(true);
    expect(isUpcomingAssessment(item({ status: "COMPLETED", startsAt: "2026-10-06T04:00:00.000Z" }), NOW)).toBe(
      false,
    );
  });

  it("EUP-02 completion pending is derived only — never auto-completes", () => {
    const past = item({ startsAt: "2026-10-04T04:00:00.000Z" });
    expect(isCompletionPendingAssessment(past, NOW)).toBe(true);
    expect(past.status).toBe("SCHEDULED");
    expect(isCompletionPendingAssessment(item({ startsAt: "2026-10-06T04:00:00.000Z" }), NOW)).toBe(false);
    expect(isCompletionPendingAssessment(item({ status: "COMPLETED", startsAt: "2026-10-04T04:00:00.000Z" }), NOW)).toBe(
      false,
    );
  });

  it("EUP-03 day labels include Today, Tomorrow, Upcoming and Past Due", () => {
    expect(assessmentRelativeDayLabel(item({ startsAt: "2026-10-05T08:00:00.000Z" }), NOW, TZ)).toBe("Today");
    expect(assessmentRelativeDayLabel(item({ startsAt: "2026-10-06T04:00:00.000Z" }), NOW, TZ)).toBe("Tomorrow");
    expect(assessmentRelativeDayLabel(item({ startsAt: "2026-10-09T04:00:00.000Z" }), NOW, TZ)).toBe("Upcoming");
    expect(assessmentRelativeDayLabel(item({ startsAt: "2026-10-04T04:00:00.000Z" }), NOW, TZ)).toBe("Past Due");
  });

  it("EUP-04 summarizeAssessments counts upcoming and completionPending separately", () => {
    const summary = summarizeAssessments(
      [
        item({ startsAt: "2026-10-06T04:00:00.000Z" }),
        item({ id: "20000000-0000-4000-8000-000000000002", startsAt: "2026-10-04T04:00:00.000Z" }),
        item({ id: "20000000-0000-4000-8000-000000000003", status: "COMPLETED", startsAt: "2026-09-20T04:00:00.000Z" }),
      ],
      NOW,
    );
    expect(summary.upcoming).toBe(1);
    expect(summary.completionPending).toBe(1);
    expect(summary.scheduled).toBe(2);
    expect(summary.completed).toBe(1);
  });
});

describe("Calendar and operational views", () => {
  const upcoming = item({ startsAt: "2026-10-06T04:00:00.000Z", title: "Upcoming Test" });
  const pending = item({
    id: "20000000-0000-4000-8000-000000000002",
    startsAt: "2026-10-04T04:00:00.000Z",
    title: "Past Due Test",
  });
  const today = item({
    id: "20000000-0000-4000-8000-000000000003",
    startsAt: "2026-10-05T08:00:00.000Z",
    title: "Today Test",
  });
  const cancelled = item({
    id: "20000000-0000-4000-8000-000000000004",
    status: "CANCELLED",
    startsAt: "2026-10-03T04:00:00.000Z",
    title: "Cancelled Test",
  });
  const all = [upcoming, pending, today, cancelled];

  it("ECAL-01 ops views filter without inventing stored statuses", () => {
    expect(parseAssessmentOpsView("pending")).toBe("pending");
    expect(parseAssessmentOpsView("bogus")).toBe("all");
    expect(parseAssessmentCalendarMode("month")).toBe("month");
    expect(filterAssessmentsByOpsView(all, "upcoming", NOW, TZ).map((i) => i.title)).toEqual([
      "Today Test",
      "Upcoming Test",
    ]);
    expect(filterAssessmentsByOpsView(all, "pending", NOW, TZ).map((i) => i.title)).toEqual(["Past Due Test"]);
    expect(filterAssessmentsByOpsView(all, "today", NOW, TZ).map((i) => i.title)).toEqual(["Today Test"]);
    expect(filterAssessmentsByOpsView(all, "cancelled", NOW, TZ).map((i) => i.title)).toEqual(["Cancelled Test"]);
    expect(assessmentInOpsView(pending, "pending", NOW, TZ)).toBe(true);
  });

  it("ECAL-02 month and list calendar entries expose required fields without Marks", () => {
    const entry = toAssessmentCalendarEntry(upcoming, NOW, TZ);
    expect(entry).toMatchObject({
      title: "Upcoming Test",
      assessmentType: "INTERNAL_TEST",
      subjectLabel: "CS101 — Programming",
      sectionLabel: "A",
      status: "SCHEDULED",
      completionPending: false,
    });
    expect(entry.civilDate).toBe("2026-10-06");
    expect(Object.keys(entry).join(" ")).not.toMatch(MARKS_RE);

    const grouped = groupAssessmentCalendarByDay([
      toAssessmentCalendarEntry(upcoming, NOW, TZ),
      toAssessmentCalendarEntry(today, NOW, TZ),
    ]);
    expect(grouped.map((d) => d.date)).toEqual(["2026-10-05", "2026-10-06"]);

    const month = buildAssessmentMonthGrid(
      all.map((i) => toAssessmentCalendarEntry(i, NOW, TZ)),
      "2026-10-01",
    );
    expect(month?.yearMonth).toBe("2026-10");
    expect(month?.days).toHaveLength(31);
    expect(month?.days.find((d) => d.date === "2026-10-06")?.entries).toHaveLength(1);
  });

  it("ECAL-03 calendar list renders Completion Pending and Mark Complete", () => {
    const entries = [toAssessmentCalendarEntry(pending, NOW, TZ)];
    const html = render(
      createElement(AssessmentCalendarList, {
        entries,
        basePath: "/academics/admin/assessments",
        role: "ACADEMIC_ADMIN",
        timeZone: TZ,
      }),
    );
    expect(html).toContain('data-derived-state="completion-pending"');
    expect(html).toContain("Completion Pending");
    expect(html).toContain('data-action="COMPLETE"');
    expect(html).toContain("Mark Complete");
    expect(html).toContain('data-day-label="Past Due"');
    expect(html).not.toMatch(MARKS_RE);
  });

  it("ECAL-04 month calendar renders entries by day", () => {
    const html = render(
      createElement(AssessmentMonthCalendar, {
        entries: all.map((i) => toAssessmentCalendarEntry(i, NOW, TZ)),
        basePath: "/academics/faculty/assessments",
        anchorDate: "2026-10-01",
        timeZone: TZ,
      }),
    );
    expect(html).toContain('data-calendar-mode="month"');
    expect(html).toContain("Upcoming Test");
    expect(html).toContain("Today Test");
  });

  it("ECAL-05 Admin ops tabs include Completion Pending and Cancelled; Faculty omits Cancelled", () => {
    const admin = render(
      createElement(AssessmentOpsTabs, {
        basePath: "/academics/admin/assessments",
        role: "ACADEMIC_ADMIN",
        ops: "all",
        layout: "list",
        counts: { pending: 1, cancelled: 2, upcoming: 3 },
      }),
    );
    expect(admin).toContain('data-ops="pending"');
    expect(admin).toContain('data-ops="cancelled"');
    expect(admin).toContain('data-layout="month"');

    const faculty = render(
      createElement(AssessmentOpsTabs, {
        basePath: "/academics/faculty/assessments",
        role: "FACULTY",
        ops: "upcoming",
        layout: "list",
        counts: { upcoming: 1, pending: 1, completed: 2 },
      }),
    );
    expect(faculty).toContain('data-ops="upcoming"');
    expect(faculty).toContain('data-ops="pending"');
    expect(faculty).toContain('data-ops="completed"');
    expect(faculty).not.toContain('data-ops="cancelled"');
  });

  it("ECAL-06 list view integrates Admissions-parity tabs and Library filtering", () => {
    const list: AssessmentListResult = {
      persistence: "UNAVAILABLE",
      items: all,
      summary: summarizeAssessments(all, NOW),
      total: all.length,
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
        ops: "pending",
        layout: "list",
        nowIso: NOW,
      }),
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain("Past Due Test");
    expect(html).not.toContain("Upcoming Test");
    for (const status of ["OVERDUE", "PENDING_COMPLETION", "IN_PROGRESS", "PUBLISHED"]) {
      expect(html).not.toContain(status);
    }
  });
});

describe("Workflow actions by role", () => {
  it("EACT-01 DRAFT schedule, SCHEDULED reschedule/complete; Faculty cannot cancel", () => {
    expect(availableAssessmentMutations("DRAFT", "ACADEMIC_ADMIN")).toEqual(
      expect.arrayContaining(["SCHEDULE", "CANCEL"]),
    );
    expect(availableAssessmentMutations("SCHEDULED", "FACULTY_COORDINATOR")).toEqual(
      expect.arrayContaining(["RESCHEDULE", "COMPLETE", "CANCEL"]),
    );
    expect(availableAssessmentMutations("SCHEDULED", "FACULTY")).toEqual(["RESCHEDULE", "COMPLETE"]);
    expect(availableAssessmentMutations("DRAFT", "FACULTY")).toEqual(["UPDATE_DRAFT", "SCHEDULE"]);
    expect(availableAssessmentMutations("SCHEDULED", "FACULTY")).not.toContain("CANCEL");
  });

  it("EACT-02 AssessmentActions expose Schedule / Reschedule / Complete; Faculty has no Cancel", () => {
    const scheduled = {
      ...item(),
      programmeId: ID.programme,
      batchId: ID.batch,
      semesterId: ID.semester,
      sectionId: ID.section,
      subjectId: ID.subject,
      instructions: null,
      cancellationReason: null,
      createdByLabel: "Dr. Rao",
      createdAt: "2026-09-28T04:00:00.000Z",
      updatedAt: "2026-09-28T05:00:00.000Z",
    };
    const faculty = render(
      createElement(AssessmentActions, {
        assessment: scheduled,
        role: "FACULTY",
        basePath: "/academics/faculty/assessments",
        timeZone: TZ,
      }),
    );
    expect(faculty).toContain("Reschedule");
    expect(faculty).toContain("Complete");
    expect(faculty).not.toMatch(/\bCancel\b/);

    const draft = { ...scheduled, status: "DRAFT" as const, studentVisibleAt: null };
    const admin = render(
      createElement(AssessmentActions, {
        assessment: draft,
        role: "ACADEMIC_ADMIN",
        basePath: "/academics/admin/assessments",
        timeZone: TZ,
        initialDialog: "SCHEDULE",
      }),
    );
    expect(admin).toContain("Schedule");
  });

  it("EACT-03 canonical statuses remain exactly four", () => {
    expect([...ACADEMIC_ASSESSMENT_STATUSES]).toEqual(["DRAFT", "SCHEDULED", "COMPLETED", "CANCELLED"]);
  });
});

describe("Notification contracts", () => {
  it("ENOT-01 scheduled / rescheduled / cancelled map to reserved ASSESSMENT_* keys", () => {
    expect(assessmentNotificationEventKeyForAction("SCHEDULE")).toBe("ASSESSMENT_CREATED");
    expect(assessmentNotificationEventKeyForAction("RESCHEDULE")).toBe("ASSESSMENT_UPDATED");
    expect(assessmentNotificationEventKeyForAction("CANCEL")).toBe("ASSESSMENT_UPDATED");
    expect(assessmentNotificationEventKeyForAction("COMPLETE")).toBeNull();
    expect(templateKeyForEvent("ASSESSMENT_CREATED")).toBe("assessment.created.v1");
    expect(templateKeyForEvent("ASSESSMENT_UPDATED")).toBe("assessment.updated.v1");
  });

  it("ENOT-02 notification payloads use concise copy without IDs", () => {
    const scheduled = renderAssessmentNotificationPayload({
      intent: "SCHEDULED",
      assessmentTitle: "Unit Test 1",
      subjectLabel: "CS101 — Programming",
      sectionLabel: "A",
      scheduleLabel: "6 Oct 2026, 09:30",
    });
    expect(scheduled.title).toBe("Assessment Scheduled");
    expect(scheduled.body).toContain("Unit Test 1 for CS101 — Programming is scheduled for 6 Oct 2026, 09:30");
    expect(scheduled.eventKey).toBe("ASSESSMENT_CREATED");

    const rescheduled = renderAssessmentNotificationPayload({
      intent: "RESCHEDULED",
      assessmentTitle: "Unit Test 1",
      subjectLabel: "CS101 — Programming",
      sectionLabel: "A",
      scheduleLabel: "8 Oct 2026, 10:00",
    });
    expect(rescheduled.title).toBe("Assessment Rescheduled");
    expect(rescheduled.body).toContain("moved to 8 Oct 2026, 10:00");

    const cancelled = renderAssessmentNotificationPayload({
      intent: "CANCELLED",
      assessmentTitle: "Unit Test 1",
      subjectLabel: "CS101 — Programming",
      sectionLabel: "A",
    });
    expect(cancelled.title).toBe("Assessment Cancelled");
    expect(cancelled.body).toBe("Unit Test 1 has been cancelled.");

    for (const payload of [scheduled, rescheduled, cancelled]) {
      expect(`${payload.title} ${payload.body}`).not.toMatch(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );
      expect(`${payload.title} ${payload.body}`).not.toMatch(MARKS_RE);
    }
  });

  it("ENOT-03 recipient scope requires ACTIVE profile + ACTIVE enrolment matching class", () => {
    const contract = buildAssessmentNotificationRecipientContract(SCOPE, "SCHEDULED");
    expect(contract.students).toEqual({
      requireActiveProfile: true,
      requireActiveEnrolment: true,
      matchScope: SCOPE,
    });
    expect(contract.includeFaculty).toBe(false);
    expect(buildAssessmentNotificationRecipientContract(SCOPE, "CANCELLED").includeFaculty).toBe(true);
    expect(shouldNotifyAssessmentStudents("SCHEDULED")).toBe(true);
    expect(shouldNotifyAssessmentOnComplete()).toBe(false);
  });

  it("ENOT-04 intent builder returns null for COMPLETE and never fakes delivery", () => {
    const scheduled = buildAssessmentNotificationIntent({
      action: "SCHEDULE",
      assessmentTitle: "Quiz",
      subjectLabel: "Math",
      sectionLabel: "B",
      scheduleLabel: "tomorrow",
      scope: SCOPE,
    });
    expect(scheduled?.payload.eventKey).toBe("ASSESSMENT_CREATED");
    expect(scheduled?.recipients.students.requireActiveEnrolment).toBe(true);

    expect(
      buildAssessmentNotificationIntent({
        action: "COMPLETE",
        assessmentTitle: "Quiz",
        subjectLabel: "Math",
        sectionLabel: "B",
        scope: SCOPE,
      }),
    ).toBeNull();
  });

  it("ENOT-05 assessment CTAs deep-link by role without Marks paths", () => {
    expect(assessmentCtaPath("STUDENT")).toBe("/academics/student/assessments");
    expect(assessmentCtaPath("FACULTY", "20000000-0000-4000-8000-000000000001")).toBe(
      "/academics/faculty/assessments/20000000-0000-4000-8000-000000000001",
    );
    expect(deepLinkForRole("ASSESSMENT_CREATED", "STUDENT")).toBe("/academics/student/assessments");
    expect(deepLinkForRole("ASSESSMENT_UPDATED", "FACULTY")).toBe("/academics/faculty/assessments");
    expect(deepLinkForRole("ASSESSMENT_CREATED", "MODULE_ADMIN")).toBe("/academics/admin/assessments");
  });
});

describe("Timetable overlap warning contract", () => {
  it("EWARN-01 same-section overlap is WARNING only", () => {
    const warnings = warnAssessmentTimetableOverlap(
      { sectionId: ID.section, civilDate: "2026-10-06", startTime: "09:00", endTime: "10:00" },
      [
        {
          sectionId: ID.section,
          civilDate: "2026-10-06",
          startTime: "09:30",
          endTime: "10:30",
          subjectLabel: "Programming Lab",
        },
      ],
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.severity).toBe("WARNING");
    expect(warnings[0]?.message).toMatch(/still save/);
  });
});

describe("No Marks / no new statuses", () => {
  it("ESAFE-01 empty summary includes completionPending and no invented statuses", () => {
    expect(EMPTY_ASSESSMENT_SUMMARY).toMatchObject({ completionPending: 0, upcoming: 0 });
    expect(Object.keys(EMPTY_ASSESSMENT_SUMMARY).join(" ")).not.toMatch(/overdue|in_progress|published/i);
    expect(facultyAssessmentScopeOptions([]).subjects).toEqual([]);
  });
});
