import { describe, expect, it } from "vitest";
import {
  decideInboundAssociation,
  INBOUND_ATTACHMENT_MAX_COUNT,
  resolveInstitutionFromInboundRoute,
} from "@/lib/email/inbound-association";
import { isEmailInboundEnabled, parseResendInboundIdentity } from "@/lib/email/inbound-feature";
import { isAcademicsAssessmentNotificationsEnabled } from "@/lib/notifications/academic-email-feature";
import { isEmailDeliveryDeadLetter } from "@/lib/notifications/dead-letter";
import {
  DEFAULT_EMAIL_EVENT_POLICY,
  isEmailRequested,
  normalizeEmailEventPolicy,
} from "@/lib/notifications/policy";
import {
  isTimetableEmailEvent,
  renderAcademicGenericEmail,
  templateKeyForEvent,
} from "@/lib/notifications/templates";
import {
  DEFAULT_PLACEMENT_EMAIL_EVENT_POLICY,
  isPlacementEmailEventEnabled,
  isPlacementsTransactionalEmailEnabled,
} from "@/lib/placement/placement-email-feature";
import { buildPlacementEmailPlan } from "@/lib/placement/placement-email-templates";
import { ACTIVE_EMAIL_EVENT_KEYS } from "@/types/notifications";
import { buildAssessmentNotificationIntent } from "@/lib/academic/assessment-notifications";

describe("academics email policy expansion", () => {
  it("exposes assessment and announcement keys defaulting to false", () => {
    expect(ACTIVE_EMAIL_EVENT_KEYS).toContain("ASSESSMENT_CREATED");
    expect(ACTIVE_EMAIL_EVENT_KEYS).toContain("ANNOUNCEMENT_PUBLISHED");
    const policy = normalizeEmailEventPolicy(undefined);
    expect(policy.ASSESSMENT_CREATED).toBe(false);
    expect(policy.ASSESSMENT_UPDATED).toBe(false);
    expect(policy.ANNOUNCEMENT_PUBLISHED).toBe(false);
    expect(isEmailRequested(DEFAULT_EMAIL_EVENT_POLICY, "ASSESSMENT_CREATED")).toBe(false);
  });

  it("keeps assessment mutation fan-out disabled by default", () => {
    expect(isAcademicsAssessmentNotificationsEnabled("")).toBe(false);
    expect(isAcademicsAssessmentNotificationsEnabled("true")).toBe(true);
  });

  it("renders non-timetable academics email without leaking raw html", () => {
    expect(isTimetableEmailEvent("ASSESSMENT_CREATED")).toBe(false);
    const rendered = renderAcademicGenericEmail("ASSESSMENT_CREATED", {
      institutionName: "QA College",
      title: "Assessment Scheduled",
      bodyText: 'Quiz <script>alert(1)</script> for Maths',
      ctaUrl: "/academics/student/assessments",
    });
    expect(rendered.subject).toContain("QA College");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(templateKeyForEvent("ASSESSMENT_CREATED")).toBe("assessment.created.v1");
  });

  it("builds assessment schedule intent for supported actions", () => {
    const plan = buildAssessmentNotificationIntent({
      action: "SCHEDULE",
      assessmentTitle: "Midterm",
      subjectLabel: "Finance",
      sectionLabel: "A",
      scheduleLabel: "2026-11-20 10:00",
      scope: {
        institutionId: "inst",
        programmeId: "p",
        batchId: "b",
        semesterId: "s",
        sectionId: "sec",
        subjectId: "sub",
      },
    });
    expect(plan?.payload.eventKey).toBe("ASSESSMENT_CREATED");
  });
});

describe("placements transactional email gates", () => {
  it("defaults master flag and event policy to off", () => {
    expect(isPlacementsTransactionalEmailEnabled("")).toBe(false);
    expect(isPlacementEmailEventEnabled("PLACEMENT_INTERVIEW_SCHEDULED")).toBe(false);
    expect(DEFAULT_PLACEMENT_EMAIL_EVENT_POLICY.PLACEMENT_OFFER_PUBLISHED).toBe(false);
  });

  it("plans send only when explicitly enabled with a recipient", () => {
    const disabled = buildPlacementEmailPlan({
      eventKey: "PLACEMENT_INTERVIEW_SCHEDULED",
      enabled: false,
      toEmail: "student@college.edu",
      recipientName: "Ada",
      institutionName: "QA College",
      summaryLine: "Interview on Monday",
      ctaUrl: "https://app.example/placements",
      idempotencyKey: "k1",
    });
    expect(disabled.shouldSend).toBe(false);

    const enabled = buildPlacementEmailPlan({
      eventKey: "PLACEMENT_INTERVIEW_SCHEDULED",
      enabled: true,
      toEmail: "student@college.edu",
      recipientName: "Ada",
      institutionName: "QA College",
      summaryLine: "Interview on Monday",
      ctaUrl: "https://app.example/placements",
      idempotencyKey: "k1",
    });
    expect(enabled.shouldSend).toBe(true);
    if (enabled.shouldSend) {
      expect(enabled.rendered.subject).toContain("Interview scheduled");
      expect(enabled.to).toBe("student@college.edu");
    }
  });
});

describe("inbound association safety", () => {
  it("quarantines ambiguous and cross-institution matches", () => {
    const identity = parseResendInboundIdentity({
      data: {
        email_id: "inb_1",
        from: "a@student.edu",
        to: "admissions@college.edu",
        subject: "Re: docs",
      },
    })!;

    expect(
      decideInboundAssociation({
        identity,
        candidates: [
          { institutionId: "i1", recordType: "LEAD", recordId: "l1", matchReason: "EXACT_FROM_EMAIL" },
          { institutionId: "i1", recordType: "LEAD", recordId: "l2", matchReason: "EXACT_FROM_EMAIL" },
        ],
      }).outcome,
    ).toBe("QUARANTINED");

    expect(
      decideInboundAssociation({
        identity,
        candidates: [
          { institutionId: "i1", recordType: "LEAD", recordId: "l1", matchReason: "EXACT_FROM_EMAIL" },
          { institutionId: "i2", recordType: "LEAD", recordId: "l2", matchReason: "EXACT_FROM_EMAIL" },
        ],
      }),
    ).toMatchObject({ outcome: "QUARANTINED", reason: "CROSS_INSTITUTION_CONFLICT" });
  });

  it("associates only on a single unambiguous candidate", () => {
    const identity = parseResendInboundIdentity({
      data: { email_id: "inb_2", from: "a@student.edu", to: "admissions@college.edu", subject: "Hi" },
    })!;
    expect(
      decideInboundAssociation({
        identity,
        candidates: [
          { institutionId: "i1", recordType: "LEAD", recordId: "l1", matchReason: "IN_REPLY_TO" },
        ],
      }),
    ).toEqual({
      outcome: "ASSOCIATED",
      institutionId: "i1",
      recordType: "LEAD",
      recordId: "l1",
      matchReason: "IN_REPLY_TO",
    });
  });

  it("detects duplicates and attachment policy breaches", () => {
    const identity = parseResendInboundIdentity({
      data: { email_id: "inb_3", from: "a@student.edu", to: "admissions@college.edu" },
    })!;
    expect(
      decideInboundAssociation({
        identity,
        candidates: [],
        alreadyProcessedProviderIds: new Set(["inb_3"]),
      }).outcome,
    ).toBe("DUPLICATE");
    expect(
      decideInboundAssociation({
        identity,
        candidates: [
          { institutionId: "i1", recordType: "LEAD", recordId: "l1", matchReason: "EXACT_FROM_EMAIL" },
        ],
        attachmentCount: INBOUND_ATTACHMENT_MAX_COUNT + 1,
      }),
    ).toMatchObject({ outcome: "QUARANTINED", reason: "ATTACHMENT_POLICY" });
  });

  it("resolves inbound mailbox routing exactly once", () => {
    expect(
      resolveInstitutionFromInboundRoute("admissions@college.edu", [
        { toEmail: "admissions@college.edu", institutionId: "i1" },
      ]),
    ).toBe("i1");
    expect(
      resolveInstitutionFromInboundRoute("admissions@college.edu", [
        { toEmail: "admissions@college.edu", institutionId: "i1" },
        { toEmail: "admissions@college.edu", institutionId: "i2" },
      ]),
    ).toBeNull();
    expect(isEmailInboundEnabled(undefined)).toBe(false);
  });
});

describe("email dead-letter visibility", () => {
  it("flags bounced and terminal failed rows", () => {
    expect(isEmailDeliveryDeadLetter({ status: "BOUNCED" })).toBe(true);
    expect(isEmailDeliveryDeadLetter({ status: "FAILED", nextAttemptAt: null })).toBe(true);
    expect(isEmailDeliveryDeadLetter({ status: "FAILED", nextAttemptAt: "2026-11-11T00:00:00Z" })).toBe(false);
    expect(isEmailDeliveryDeadLetter({ status: "PROVIDER_ACCEPTED" })).toBe(false);
  });
});
