import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase } from "../helpers/memory-supabase";
import {
  SHIPPED_INTERVIEW_INVITATION_HISTORY,
  replacementForShippedInterviewInvitation,
  defaultTemplateByCode,
} from "@/lib/admissions/communications/default-templates";
import {
  formatInterviewSchedule,
  interviewAccessInstruction,
  interviewInvitationIdempotencyKey,
  planStudentInterviewInvitation,
} from "@/lib/admissions/interview-invitation";
import { formatTemplateDateTime } from "@/lib/admissions/communications/policy";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const APP_A = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3";
const INTERVIEW_A = "dddddddd-dddd-4ddd-8ddd-ddddddddddd4";
const HTTPS = "https://meet.example.com/room";

describe("interview invitation content", () => {
  it("includes a valid https link for an online interview", () => {
    const access = interviewAccessInstruction({
      mode: "ONLINE",
      meetingLink: HTTPS,
      venue: null,
    });
    expect(access).toBe(HTTPS);
  });

  it("gives on-campus interviews an arrival instruction and no meeting link", () => {
    const access = interviewAccessInstruction({
      mode: "OFFLINE",
      meetingLink: HTTPS,
      venue: "Room 2",
    });
    expect(access).toBe("Please arrive on time for your on-campus interview. Venue: Room 2.");
    expect(access).not.toContain("https://");
  });

  it("does not copy an invalid meeting link into the email", () => {
    for (const meetingLink of ["javascript:alert(1)", "data:text/html,hi", "http://meet.example.com/room"]) {
      const access = interviewAccessInstruction({ mode: "ONLINE", meetingLink, venue: null });
      expect(access).toBe("The admissions team will share the meeting link separately.");
      expect(String(access).toLowerCase()).not.toContain("javascript:");
      expect(String(access).toLowerCase()).not.toContain("data:");
    }
  });

  it("uses the institution timezone and not a server fallback", () => {
    const schedule = formatInterviewSchedule("2026-10-01T04:30:00.000Z", "Asia/Kolkata");
    expect(schedule).toEqual({
      interview_date: "1 Oct 2026",
      interview_time: "10:00",
      interview_timezone: "Asia/Kolkata",
    });
    expect(formatInterviewSchedule("2026-10-01T04:30:00.000Z", null)).toBeNull();
    expect(formatInterviewSchedule("2026-10-01T04:30:00.000Z", "Not/AZone")).toBeNull();
  });

  it("keeps the institution-local date when the interview is near midnight", () => {
    const schedule = formatInterviewSchedule("2026-10-01T18:30:00.000Z", "Asia/Kolkata");
    expect(schedule?.interview_date).toBe("2 Oct 2026");
    expect(schedule?.interview_time).toBe("00:00");
    expect(schedule?.interview_timezone).toBe("Asia/Kolkata");
  });

  it("leaves optional venue and link empty without inventing an address", () => {
    expect(
      interviewAccessInstruction({ mode: "OFFLINE", meetingLink: null, venue: "   " }),
    ).toBe("Please arrive on time for your on-campus interview.");
    expect(
      interviewAccessInstruction({ mode: "ONLINE", meetingLink: "", venue: null }),
    ).not.toMatch(/https?:|javascript:/i);
  });
});

describe("invitation queue", () => {
  const firstAt = "2026-10-02T04:30:00.000Z";
  const nextAt = "2026-10-03T04:30:00.000Z";
  const key = interviewInvitationIdempotencyKey(INTERVIEW_A, firstAt);

  it("leaves a queued invitation in place after reschedule", () => {
    expect(
      planStudentInterviewInvitation({
        jobs: [{ status: "PENDING", idempotency_key: key }],
        interviewId: INTERVIEW_A,
        scheduledAt: nextAt,
        createWhenNone: false,
      }),
    ).toEqual({ action: "reuse-unsent" });
  });

  it("queues one new invitation after the previous one was sent", () => {
    const plan = planStudentInterviewInvitation({
      jobs: [{ status: "SENT", idempotency_key: key }],
      interviewId: INTERVIEW_A,
      scheduledAt: nextAt,
      createWhenNone: false,
    });
    expect(plan).toEqual({
      action: "queue",
      idempotencyKey: interviewInvitationIdempotencyKey(INTERVIEW_A, nextAt),
    });
  });

  it("does not queue a duplicate for the same saved schedule", () => {
    expect(
      planStudentInterviewInvitation({
        jobs: [{ status: "SENT", idempotency_key: key }],
        interviewId: INTERVIEW_A,
        scheduledAt: firstAt,
        createWhenNone: true,
      }),
    ).toEqual({ action: "already-queued" });
  });

  it("does not create an invitation on reschedule when none was requested", () => {
    expect(
      planStudentInterviewInvitation({
        jobs: [],
        interviewId: INTERVIEW_A,
        scheduledAt: nextAt,
        createWhenNone: false,
      }),
    ).toEqual({ action: "skip" });
  });

  it("ignores another interview when deciding duplicates", () => {
    const plan = planStudentInterviewInvitation({
      jobs: [
        {
          status: "PENDING",
          idempotency_key: interviewInvitationIdempotencyKey(
            "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5",
            firstAt,
          ),
        },
      ],
      interviewId: INTERVIEW_A,
      scheduledAt: firstAt,
      createWhenNone: true,
    });
    expect(plan.action).toBe("queue");
  });
});

describe("shipped invitation template", () => {
  it("leaves a customized template unchanged", () => {
    expect(
      replacementForShippedInterviewInvitation({
        subject: "Please attend your interview",
        bodyText: "Dear {{applicant_name}}, please attend.",
        bodyHtml: null,
      }),
    ).toBeNull();
  });

  it("upgrades only the historical shipped default", () => {
    const historical = SHIPPED_INTERVIEW_INVITATION_HISTORY[0]!;
    const next = replacementForShippedInterviewInvitation({
      subject: historical.subject,
      bodyText: historical.bodyText,
      bodyHtml: null,
    });
    const current = defaultTemplateByCode("INTERVIEW_INVITATION_STUDENT");
    expect(next).toEqual({ subject: current?.subject, bodyText: current?.bodyText });
    expect(next?.bodyText).toContain("{{interview_date}}");
    expect(next?.bodyText).toContain("{{interview_timezone}}");
    expect(next?.bodyText).not.toContain("{{support_email}}");
    expect(
      replacementForShippedInterviewInvitation({
        subject: historical.subject,
        bodyText: historical.bodyText,
        bodyHtml: "<p>Custom html</p>",
      }),
    ).toBeNull();
  });

  it("does not upgrade a template that is already current", () => {
    const current = defaultTemplateByCode("INTERVIEW_INVITATION_STUDENT")!;
    expect(
      replacementForShippedInterviewInvitation({
        subject: current.subject,
        bodyText: current.bodyText,
        bodyHtml: null,
      }),
    ).toBeNull();
  });
});

describe("worker reads the saved interview", () => {
  let client: ReturnType<typeof createMemorySupabase>;

  beforeEach(() => {
    client = createMemorySupabase({
      tables: {
        institutions: [{ id: INST_A, name: "Institute A", timezone: "Asia/Kolkata" }],
        admission_applications: [
          {
            id: APP_A,
            institution_id: INST_A,
            application_number: "APP-1",
            applicant_id: null,
            admission_program_offering_id: null,
            awarding_university_id: null,
          },
        ],
        admission_interviews: [
          {
            id: INTERVIEW_A,
            institution_id: INST_A,
            application_id: APP_A,
            status: "SCHEDULED",
            scheduled_at: "2026-10-01T18:30:00.000Z",
            mode: "ONLINE",
            meeting_link: HTTPS,
            venue: null,
          },
        ],
      },
    });
  });

  function job(overrides: Record<string, unknown> = {}) {
    return {
      id: "job-1",
      institution_id: INST_A,
      application_id: APP_A,
      lead_id: null,
      domain_event_id: null,
      recipient_key: "applicant:person:email",
      recipient_type: "APPLICANT",
      trigger_source: "MANUAL",
      idempotency_key: interviewInvitationIdempotencyKey(INTERVIEW_A, "2026-10-01T18:30:00.000Z"),
      variable_overrides: { meeting_link: "javascript:alert(1)" },
      ...overrides,
    };
  }

  it("renders the saved online interview in the institution timezone", async () => {
    const { buildTemplateVars } = await import("@/server/services/admissions/communications/worker");
    const vars = await buildTemplateVars(client as never, job() as never);
    expect(vars.institution_name).toBe("Institute A");
    expect(vars.interview_date).toBe("2 Oct 2026");
    expect(vars.interview_time).toBe("00:00");
    expect(vars.interview_timezone).toBe("Asia/Kolkata");
    expect(vars.interview_mode).toBe("Online");
    expect(vars.meeting_link).toBe(HTTPS);
    expect(vars.interview_access).toBe(HTTPS);
    expect(JSON.stringify(vars)).not.toContain("javascript:");
  });

  it("uses the rescheduled saved row and does not rewrite an earlier render", async () => {
    const { buildTemplateVars } = await import("@/server/services/admissions/communications/worker");
    const sent = await buildTemplateVars(client as never, job() as never);
    client.db.tables.admission_interviews![0]!.scheduled_at = "2026-11-01T04:30:00.000Z";
    client.db.tables.admission_interviews![0]!.mode = "OFFLINE";
    client.db.tables.admission_interviews![0]!.meeting_link = null;
    client.db.tables.admission_interviews![0]!.venue = "Hall A";
    const queued = await buildTemplateVars(client as never, job() as never);
    expect(sent.interview_mode).toBe("Online");
    expect(sent.meeting_link).toBe(HTTPS);
    expect(queued.interview_mode).toBe("On Campus");
    expect(queued.meeting_link).toBeNull();
    expect(queued.interview_access).toContain("Hall A");
    expect(queued.interview_access).not.toContain("https://");
    expect(queued.interview_date).toBe("1 Nov 2026");
  });

  it("does not read an interview saved for another institution", async () => {
    client.db.tables.admission_interviews![0]!.institution_id = INST_B;
    client.db.tables.admission_interviews![0]!.meeting_link = "https://secret.example/other";
    const { buildTemplateVars } = await import("@/server/services/admissions/communications/worker");
    const vars = await buildTemplateVars(client as never, job() as never);
    expect(JSON.stringify(vars)).not.toContain("secret.example");
    expect(vars.interview_mode ?? null).toBeNull();
    expect(vars.interview_at).toBeNull();
  });

  it("keeps the legacy interview_at formatter for templates that still use it", () => {
    expect(formatTemplateDateTime("2026-10-01T04:30:00.000Z", "Asia/Kolkata")).toContain("10:00");
  });
});
