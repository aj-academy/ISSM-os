import { describe, expect, it } from "vitest";
import {
  interviewAppointmentCancelSchema,
  interviewAppointmentRescheduleSchema,
  interviewAppointmentScheduleSchema,
  interviewAttendanceCorrectSchema,
  interviewFeedbackUpsertSchema,
  interviewPanelistUpsertSchema,
  interviewSessionCancelSchema,
  interviewSessionInputSchema,
} from "@/lib/validation/placement";

const stageId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
const studentId = "33333333-3333-4333-8333-333333333333";
const appointmentId = "44444444-4444-4444-8444-444444444444";

describe("placement interview validation", () => {
  it("accepts a valid session create payload", () => {
    const parsed = interviewSessionInputSchema.safeParse({
      stageId,
      title: "Technical panel 1",
      startsAt: "2026-09-22T10:00",
      endsAt: "2026-09-22T13:00",
      mode: "IN_PERSON",
      venue: "Seminar Hall",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects session end at or before start", () => {
    const parsed = interviewSessionInputSchema.safeParse({
      stageId,
      startsAt: "2026-09-22T13:00",
      endsAt: "2026-09-22T10:00",
      mode: "ONLINE",
      meetingUrl: "https://meet.example/room",
    });
    expect(parsed.success).toBe(false);
  });

  it("requires a cancellation reason", () => {
    expect(
      interviewSessionCancelSchema.safeParse({
        id: sessionId,
        expectedStatus: "SCHEDULED",
        nextStatus: "CANCELLED",
      }).success,
    ).toBe(false);
    expect(
      interviewAppointmentCancelSchema.safeParse({
        appointmentId,
      }).success,
    ).toBe(false);
    expect(
      interviewAppointmentCancelSchema.safeParse({
        appointmentId,
        reason: "Candidate requested a later slot.",
      }).success,
    ).toBe(true);
  });

  it("accepts session-scoped panelists without College OS login", () => {
    const parsed = interviewPanelistUpsertSchema.safeParse({
      sessionId,
      fullName: "Priya Rao",
      interviewerType: "COMPANY",
      designation: "Engineering Manager",
      organization: "Acme",
      email: "priya@example.com",
    });
    expect(parsed.success).toBe(true);
  });

  it("requires a UUID student that will be validated as a P7 candidate in RPC", () => {
    expect(
      interviewAppointmentScheduleSchema.safeParse({
        sessionId,
        studentId: "not-a-student",
      }).success,
    ).toBe(false);
    expect(
      interviewAppointmentScheduleSchema.safeParse({
        sessionId,
        studentId,
      }).success,
    ).toBe(true);
  });

  it("requires a reschedule reason and attendance correction reason", () => {
    expect(
      interviewAppointmentRescheduleSchema.safeParse({
        appointmentId,
        sessionId,
      }).success,
    ).toBe(false);
    expect(
      interviewAppointmentRescheduleSchema.safeParse({
        appointmentId,
        sessionId,
        reason: "Panel delayed by one hour.",
      }).success,
    ).toBe(true);
    expect(
      interviewAttendanceCorrectSchema.safeParse({
        appointmentId,
        status: "COMPLETED",
      }).success,
    ).toBe(false);
    expect(
      interviewAttendanceCorrectSchema.safeParse({
        appointmentId,
        status: "NO_SHOW",
        reason: "Marked completed in error.",
      }).success,
    ).toBe(true);
  });

  it("accepts optional ratings and advisory recommendations only", () => {
    const parsed = interviewFeedbackUpsertSchema.safeParse({
      appointmentId,
      overallRating: 4,
      recommendation: "RECOMMEND_PROGRESS",
      strengths: "Clear communication",
    });
    expect(parsed.success).toBe(true);
    expect(
      interviewFeedbackUpsertSchema.safeParse({
        appointmentId,
        recommendation: "PROGRESSED",
      }).success,
    ).toBe(false);
    expect(
      interviewFeedbackUpsertSchema.safeParse({
        appointmentId,
        overallRating: 6,
      }).success,
    ).toBe(false);
  });
});
