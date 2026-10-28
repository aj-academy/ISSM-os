import { describe, expect, it } from "vitest";
import { deepLinkForRole, safeCtaPath, timetableCtaPath } from "@/lib/notifications/cta";
import { canApplyWebhookStatus, mapResendWebhookStatus, providerAcceptedIsNotDelivered } from "@/lib/notifications/delivery-states";
import { timetableNotificationEventKey, uniqueAssignmentIds } from "@/lib/notifications/events";
import { DEFAULT_EMAIL_EVENT_POLICY, isEmailRequested, normalizeEmailEventPolicy } from "@/lib/notifications/policy";
import {
  buildIdempotencyKey,
  canManualRetry,
  dedupeRecipients,
  excludeInactiveRecipients,
  isTerminalSuccess,
  unionAssignmentAudiences,
} from "@/lib/notifications/recipients";
import { isPermanentProviderError, isRetryableProviderError, nextAttemptAt, shouldGiveUp } from "@/lib/notifications/retry";
import { renderTimetableEmail, renderTimetableInApp, templateContainsForbiddenContent, templateKeyForEvent } from "@/lib/notifications/templates";
import { emailActionForUserStatus } from "@/lib/notifications/user-status";
import { verifySvixSignature } from "@/lib/notifications/webhook";
import { resolveNotificationRecipients } from "@/lib/notifications/recipients";

const faculty = { userId: "f1", email: "faculty@example.com", kind: "FACULTY" as const };
const studentA = { userId: "s1", email: "a@example.com", kind: "STUDENT" as const };
const studentB = { userId: "s2", email: "b@example.com", kind: "STUDENT" as const };

describe("notification engine domain", () => {
  it("NOT-01 / NOT-02 one notification per unique user even when rules overlap", () => {
    const resolved = resolveNotificationRecipients({
      assignmentRecipients: [[faculty, studentA, studentA], [studentA, studentB]],
    });
    expect(dedupeRecipients(resolved).map((row) => row.userId)).toEqual(["f1", "s1", "s2"]);
  });

  it("NOT-03 email-enabled events request delivery", () => {
    expect(isEmailRequested({ TIMETABLE_UPDATED: true }, "TIMETABLE_UPDATED")).toBe(true);
  });

  it("NOT-04 email-disabled events do not request delivery", () => {
    expect(isEmailRequested(DEFAULT_EMAIL_EVENT_POLICY, "TIMETABLE_UPDATED")).toBe(false);
    expect(normalizeEmailEventPolicy(undefined).TIMETABLE_CREATED).toBe(false);
  });

  it("NOT-07 retry keeps the same idempotency key", () => {
    const key = buildIdempotencyKey("event-1", "user-1", "timetable.updated.v1");
    expect(key).toBe("event-1:user-1:email:timetable.updated.v1");
    expect(buildIdempotencyKey("event-1", "user-1", "timetable.updated.v1")).toBe(key);
  });

  it("NOT-08 / EMAIL-10 successful delivery is not resent", () => {
    expect(isTerminalSuccess("PROVIDER_ACCEPTED")).toBe(true);
    expect(isTerminalSuccess("DELIVERED")).toBe(true);
    expect(canManualRetry("PROVIDER_ACCEPTED")).toBe(false);
    expect(canManualRetry("DELIVERED")).toBe(false);
    expect(canManualRetry("FAILED")).toBe(true);
  });

  it("NOT-09 inactive or suspended recipients are excluded or skipped", () => {
    expect(
      excludeInactiveRecipients([
        { ...studentA, userStatus: "ACTIVE", profileStatus: "ACTIVE" },
        { ...studentB, userStatus: "SUSPENDED", profileStatus: "ACTIVE" },
        { userId: "s3", email: "c@example.com", kind: "STUDENT", userStatus: "INACTIVE" },
      ]).map((row) => row.userId),
    ).toEqual(["s1"]);
    expect(emailActionForUserStatus("INACTIVE")).toBe("SKIPPED");
    expect(emailActionForUserStatus("SUSPENDED")).toBe("SKIPPED");
    expect(emailActionForUserStatus("ACTIVE")).toBe("SEND");
  });

  it("NOT-15 deep-link is correct by role and event", () => {
    expect(deepLinkForRole("TIMETABLE_UPDATED", "STUDENT", "2026-09-14")).toBe("/academics/student/timetable?week=2026-09-14");
    expect(deepLinkForRole("TIMETABLE_UPDATED", "FACULTY", "2026-09-14")).toBe("/academics/faculty/timetable?week=2026-09-14");
    expect(deepLinkForRole("TIMETABLE_UPDATED", "FACULTY_COORDINATOR")).toBe("/academics/coordinator/timetable");
    expect(deepLinkForRole("TIMETABLE_UPDATED", "SUPER_ADMIN")).toBe("/academics/admin/timetable");
    expect(safeCtaPath("https://evil.example")).toBeNull();
    expect(safeCtaPath("//evil.example")).toBeNull();
    expect(timetableCtaPath("STUDENT", "2026-09-14")).toBe("/academics/student/timetable?week=2026-09-14");
  });

  it("EMAIL-03 / EMAIL-04 retryable versus permanent failures", () => {
    expect(isRetryableProviderError(429)).toBe(true);
    expect(isRetryableProviderError(503)).toBe(true);
    expect(isRetryableProviderError("NETWORK")).toBe(true);
    expect(isPermanentProviderError(422)).toBe(true);
    expect(isPermanentProviderError("HARD_BOUNCE")).toBe(true);
    expect(shouldGiveUp(1, 5, 422)).toBe(true);
    expect(shouldGiveUp(5, 5, 429)).toBe(true);
    expect(shouldGiveUp(1, 5, 429)).toBe(false);
    expect(Date.parse(nextAttemptAt(1))).toBeGreaterThan(Date.now());
  });

  it("EMAIL-05 / EMAIL-06 bounce and accepted are distinct from delivered", () => {
    expect(mapResendWebhookStatus({ type: "email.bounced", bounceType: "permanent" })).toBe("BOUNCED");
    expect(mapResendWebhookStatus({ type: "email.delivered" })).toBe("DELIVERED");
    expect(providerAcceptedIsNotDelivered("PROVIDER_ACCEPTED")).toBe(true);
    expect(canApplyWebhookStatus("PROVIDER_ACCEPTED", "DELIVERED")).toBe(true);
    expect(canApplyWebhookStatus("DELIVERED", "BOUNCED")).toBe(false);
  });

  it("EMAIL-09 templates do not include marks, documents, or secrets", () => {
    const email = renderTimetableEmail("TIMETABLE_UPDATED", {
      institutionName: "ISSM College",
      subjectName: "Finance",
      sectionName: "A",
      date: "2026-09-14",
      startTime: "09:00",
      endTime: "10:30",
      room: "R1",
      ctaUrl: "/academics/student/timetable",
    });
    const inApp = renderTimetableInApp("TIMETABLE_UPDATED", {
      institutionName: "ISSM College",
      subjectName: "Finance",
      sectionName: "A",
      ctaUrl: "/academics/student/timetable",
    });
    expect(templateKeyForEvent("TIMETABLE_UPDATED")).toBe("timetable.updated.v1");
    expect(templateContainsForbiddenContent(`${email.html} ${email.text} ${inApp.body}`)).toBe(false);
    expect(email.html).not.toMatch(/<script/i);
    expect(email.text).toContain("Open timetable");
    expect(email.html).toContain("issm-institution-email");
    expect(email.html).toMatch(/cid:issm-institution-logo|\/email\/issm-logo\.png/);
    expect(email.attachments.length).toBeGreaterThan(0);
  });

  it("TT-NOT-01 / TT-NOT-02 draft versus publish event mapping", () => {
    expect(timetableNotificationEventKey({ action: "PUBLISH", previousStatus: "DRAFT" })).toBe("TIMETABLE_CREATED");
    expect(timetableNotificationEventKey({ action: "UPDATE", previousStatus: "DRAFT" })).toBeNull();
    expect(timetableNotificationEventKey({ action: "UPDATE", previousStatus: "PUBLISHED" })).toBe("TIMETABLE_UPDATED");
    expect(timetableNotificationEventKey({ action: "ARCHIVE", previousStatus: "DRAFT" })).toBeNull();
    expect(timetableNotificationEventKey({ action: "ARCHIVE", previousStatus: "PUBLISHED" })).toBe("TIMETABLE_UPDATED");
  });

  it("TT-NOT-03 / TT-NOT-06 audience-changing updates union old and new assignment IDs", () => {
    expect(uniqueAssignmentIds(["old", "new", "old"])).toEqual(["old", "new"]);
    const union = unionAssignmentAudiences([faculty, studentA], [faculty, studentB]);
    expect(union.map((row) => row.userId).sort()).toEqual(["f1", "s1", "s2"]);
  });

  it("TT-NOT-04 / TT-NOT-05 cancel and reschedule map to occurrence events", () => {
    expect(timetableNotificationEventKey({ action: "CANCEL", previousStatus: "PUBLISHED" })).toBe("TIMETABLE_CANCELLED");
    expect(timetableNotificationEventKey({ action: "RESCHEDULE", previousStatus: "PUBLISHED" })).toBe("TIMETABLE_RESCHEDULED");
  });

  it("rejects an unverified webhook signature", () => {
    expect(
      verifySvixSignature({
        secret: "whsec_dGVzdA==",
        payload: "{}",
        svixId: "msg_1",
        svixTimestamp: "1",
        svixSignature: "v1,not-valid",
      }),
    ).toBe(false);
  });
});
