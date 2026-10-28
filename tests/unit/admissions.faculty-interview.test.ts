import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));
vi.mock("@/server/actions/admissions-interviews", () => ({
  scheduleInterviewAction: vi.fn(),
  scheduleInterviewAndSendAction: vi.fn(),
  rescheduleInterviewAction: vi.fn(),
  cancelInterviewAction: vi.fn(),
  markInterviewNoShowAction: vi.fn(),
  startInterviewAction: vi.fn(),
}));

import { FacultyInterviewAssignments } from "@/components/dashboard/faculty-interview-assignments";
import { ApplicationInterviewPanel } from "@/components/admissions/application-interview-panel";
import {
  eligibleInterviewFaculty,
  filterInterviewFaculty,
} from "@/lib/admissions/interview-faculty";
import {
  meetingLinkForReschedule,
  resolveInterviewScheduleInstant,
} from "@/lib/admissions/interview-schedule";
import { isSafeHttpsMeetingUrl } from "@/lib/admissions/meeting-url";
import { admissionInterviewScheduleSchema } from "@/lib/validation/admissions";
import type { AdmissionApplicationInterviewPanel } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const institutionId = "11111111-1111-4111-8111-111111111111";

describe("faculty interview integration", () => {
  it("accepts an https meeting link and rejects unsafe schemes", () => {
    expect(isSafeHttpsMeetingUrl("https://meet.google.com/abc-defg-hij")).toBe(true);
    expect(isSafeHttpsMeetingUrl("https://teams.microsoft.com/l/meetup-join/1")).toBe(true);
    expect(isSafeHttpsMeetingUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsMeetingUrl("data:text/html,hi")).toBe(false);
    expect(isSafeHttpsMeetingUrl("http://meet.google.com/abc")).toBe(false);
    expect(isSafeHttpsMeetingUrl("https://user:pass@meet.google.com/abc")).toBe(false);
    expect(isSafeHttpsMeetingUrl("not a url")).toBe(false);
    expect(
      admissionInterviewScheduleSchema.safeParse({
        applicationId: "22222222-2222-4222-8222-222222222222",
        interviewRoundId: "33333333-3333-4333-8333-333333333333",
        scheduledAt: "2026-10-01T10:00",
        mode: "ONLINE",
        meetingLink: "javascript:alert(1)",
        panelUserIds: ["44444444-4444-4444-8444-444444444444"],
      }).success,
    ).toBe(false);
  });

  it("stores the schedule in the institution timezone", () => {
    expect(resolveInterviewScheduleInstant("2026-10-01T10:00", "Asia/Kolkata")).toBe(
      "2026-10-01T04:30:00.000Z",
    );
    expect(() => resolveInterviewScheduleInstant("2026-10-01T10:00", null)).toThrow(
      /timezone/i,
    );
    expect(() => resolveInterviewScheduleInstant("2026-10-01T10:00:00.000Z", "Asia/Kolkata")).toThrow(
      /institution timezone|valid schedule/i,
    );
  });

  it("keeps the saved meeting link when a reschedule does not replace it", () => {
    expect(
      meetingLinkForReschedule(null, "https://meet.google.com/existing"),
    ).toBe("https://meet.google.com/existing");
    expect(
      meetingLinkForReschedule("https://zoom.us/j/123", "https://meet.google.com/existing"),
    ).toBe("https://zoom.us/j/123");
    expect(() => meetingLinkForReschedule("javascript:alert(1)", "https://meet.google.com/existing")).toThrow(
      /https/i,
    );
  });

  it("selects only active faculty in the same institution and does not invent users", () => {
    const choices = eligibleInterviewFaculty(
      [
        {
          facultyProfileId: "fp-1",
          userId: "user-1",
          fullName: "Ada Faculty",
          department: "Computer Science",
          designation: "Professor",
          status: "ACTIVE",
          institutionId,
          userStatus: "ACTIVE",
        },
        {
          facultyProfileId: "fp-2",
          userId: null,
          fullName: "No Account",
          department: "Science",
          designation: "Lecturer",
          status: "ACTIVE",
          institutionId,
          userStatus: "ACTIVE",
        },
        {
          facultyProfileId: "fp-3",
          userId: "user-3",
          fullName: "Inactive Faculty",
          department: "Science",
          designation: null,
          status: "INACTIVE",
          institutionId,
          userStatus: "ACTIVE",
        },
        {
          facultyProfileId: "fp-4",
          userId: "user-4",
          fullName: "Other Campus",
          department: "Law",
          designation: "Professor",
          status: "ACTIVE",
          institutionId: "99999999-9999-4999-8999-999999999999",
          userStatus: "ACTIVE",
        },
        {
          facultyProfileId: "fp-5",
          userId: "user-5",
          fullName: "Suspended User",
          department: "Commerce",
          designation: "Lecturer",
          status: "ACTIVE",
          institutionId,
          userStatus: "SUSPENDED",
        },
      ],
      institutionId,
    );
    expect(choices.map((choice) => choice.fullName)).toEqual(["Ada Faculty"]);
    expect(filterInterviewFaculty(choices, "computer").map((choice) => choice.department)).toEqual([
      "Computer Science",
    ]);
    expect(filterInterviewFaculty(choices, "professor")).toHaveLength(1);
    expect(filterInterviewFaculty(choices, "law")).toHaveLength(0);
  });

  it("enforces faculty participation, overlap, panel size, https links and tenant scope in SQL", () => {
    const sql = read("supabase/migrations/20261027120000_faculty_interview_participation.sql");
    expect(sql).toContain("faculty_profiles");
    expect(sql).toContain("admission_interview_panel_assignments");
    expect(sql).not.toMatch(/insert into public\.users/i);
    expect(sql).not.toMatch(/insert into public\.faculty_profiles/i);
    expect(sql).not.toMatch(/insert into public\.admissions_staff_memberships/i);
    expect(sql).toContain("fp.institution_id = v_inst");
    expect(sql).toContain("u.institution_id = fp.institution_id");
    expect(sql).toContain("old.staff_membership_id is not null");
    expect(sql).toContain("panel member has an overlapping interview");
    expect(sql).toContain("at least % panel member(s) required");
    expect(sql).toContain("is_safe_https_meeting_url");
    expect(sql).toContain("javascript|data|file|vbscript|blob|http");
    expect(sql).toContain("list_my_faculty_interview_assignments");
    expect(sql).toContain("assignment.user_id = auth.uid()");
    expect(sql).toContain("assignment.institution_id = public.current_app_user_institution_id()");
    expect(sql).not.toContain("admission_met_attempts");
    expect(sql).not.toContain("final_score");
    const facultyList = sql.slice(sql.indexOf("function public.list_my_faculty_interview_assignments"));
    expect(facultyList).not.toContain("applicant_email");
    expect(facultyList).not.toContain("score");
  });

  it("shows faculty name, department and designation and stacks on a phone", () => {
    const html = renderToStaticMarkup(
      createElement(ApplicationInterviewPanel, {
        applicationId: "22222222-2222-4222-8222-222222222222",
        institutionId,
        institutionTimeZone: "Asia/Kolkata",
        canSchedule: true,
        canManage: false,
        eligiblePanelMembers: [
          {
            membershipId: "fp-1",
            userId: "user-1",
            roleCode: "FACULTY",
            fullName: "Ada Faculty",
            email: "",
            department: "Computer Science",
            designation: "Professor",
            source: "FACULTY",
          },
        ],
        panel: {
          rounds: [
            {
              id: "33333333-3333-4333-8333-333333333333",
              round_order: 1,
              name: "Personal",
              code: "PI",
            },
          ],
          interviews: [],
          eligibilityStatus: "ELIGIBLE",
          assessmentReady: true,
          canSchedule: true,
        } as unknown as AdmissionApplicationInterviewPanel,
      }),
    );
    expect(html).toContain("Ada Faculty");
    expect(html).toContain("Computer Science");
    expect(html).toContain("Professor");
    expect(html).toContain("Asia/Kolkata");
    expect(html).toContain("grid-cols-1");
    expect(html).toContain("md:grid-cols-2");
    expect(html).toContain('data-panel-picker');
  });

  it("shows only the signed-in faculty assignment, a safe link, and a stacked mobile layout", () => {
    const html = renderToStaticMarkup(
      createElement(FacultyInterviewAssignments, {
        institutionTimezone: "Asia/Kolkata",
        interviews: [
          {
            interviewId: "int-1",
            scheduledAt: "2026-10-01T04:30:00.000Z",
            durationMinutes: 30,
            status: "SCHEDULED",
            meetingLink: "https://meet.google.com/abc-defg-hij",
            applicationNumber: "ISSM-1001",
            programmeName: "BBA",
          },
          {
            interviewId: "int-2",
            scheduledAt: "2026-10-02T04:30:00.000Z",
            durationMinutes: 30,
            status: "SCHEDULED",
            meetingLink: "javascript:alert(1)",
            applicationNumber: "ISSM-1002",
            programmeName: "BCA",
          },
        ],
      }),
    );
    expect(html).toContain("ISSM-1001");
    expect(html).toContain("BBA");
    expect(html).toContain("Scheduled");
    expect(html).toContain('href="https://meet.google.com/abc-defg-hij"');
    expect(html).not.toContain("javascript:alert");
    expect(html).toContain("No meeting link");
    expect(html).toContain("Asia/Kolkata");
    expect(html).toContain("grid-cols-1");
    expect(html).toContain("md:grid-cols-2");
    const dashboard = read("src/server/services/dashboard/faculty-dashboard.ts");
    expect(dashboard).toContain("list_my_faculty_interview_assignments");
    expect(dashboard).not.toContain("admission_met_attempts");
    expect(dashboard).not.toContain("admission_assessment_attempts");
  });
});
