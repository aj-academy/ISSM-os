import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  ADMISSION_DEFAULT_TEMPLATES,
  ADMISSION_DEFAULT_TEMPLATE_CODES,
  unknownVariablesInDefaultTemplate,
} from "@/lib/admissions/communications/default-templates";
import {
  ADMISSION_DEFAULT_REMINDER_RULES,
  missingDefaultReminderRules,
} from "@/lib/admissions/communications/default-reminder-rules";
import {
  ADMISSION_DEFAULT_AUTOMATION_RULES,
  missingDefaultAutomationRules,
} from "@/lib/admissions/communications/default-automation-rules";
import { ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST } from "@/lib/admissions/communications/policy";
import {
  resetVendorAuthFailureBucketsForTests,
  recordVendorAuthFailureAndShouldAlert,
  VENDOR_AUTH_FAILURE_THRESHOLD,
} from "@/server/services/admissions/vendor-operational-alerts";

describe("phase-1 default communications catalog", () => {
  it("ships every required template exactly once with allowlisted variables only", () => {
    expect(ADMISSION_DEFAULT_TEMPLATES.map((t) => t.code).sort()).toEqual(
      [...ADMISSION_DEFAULT_TEMPLATE_CODES].sort(),
    );
    expect(ADMISSION_DEFAULT_TEMPLATE_CODES).toEqual(
      expect.arrayContaining([
        "APPLICATION_SUBMITTED",
        "DOCUMENT_REUPLOAD_REQUIRED",
        "MET_INVITATION",
        "MET_REMINDER",
        "INTERVIEW_INVITATION_STUDENT",
        "INTERVIEW_REMINDER",
        "COUNSELLING_SCHEDULED",
        "FEE_DISCUSSION_SCHEDULED",
        "OFFER_ISSUED",
        "OFFER_EXPIRY_REMINDER",
        "ADMISSION_CONFIRMATION_PENDING",
        "ADMISSION_CONFIRMED",
        "STUDENT_ONBOARDING",
      ]),
    );
    for (const template of ADMISSION_DEFAULT_TEMPLATES) {
      expect(unknownVariablesInDefaultTemplate(template), template.code).toEqual([]);
    }
    expect(ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST).toEqual(
      expect.arrayContaining(["document_name", "rejection_reason", "support_email"]),
    );
  });

  it("never embeds secrets, passwords, or hardcoded http(s) links in default templates", () => {
    for (const template of ADMISSION_DEFAULT_TEMPLATES) {
      const blob = `${template.name}${template.subject}${template.bodyText}`;
      expect(blob).not.toMatch(/\bQA\b|https?:|mailto:|password|SMTP_|RESEND_|api[_-]?key/i);
      if (template.code === "ADMISSION_CONFIRMED") {
        expect(blob).toMatch(/has been officially confirmed/i);
      } else {
        expect(blob).not.toMatch(/has been officially confirmed/i);
      }
      if (template.code === "ADMISSION_CONFIRMATION_PENDING") {
        expect(blob).toMatch(/not yet confirmed/i);
        expect(blob).not.toMatch(/Action Required/i);
        expect(blob).toMatch(/undergoing final admission confirmation checks/i);
      }
    }
  });

  it("includes MET/PI/counselling/fee and offer-expiry reminder defaults", () => {
    expect(ADMISSION_DEFAULT_REMINDER_RULES).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "ASSESSMENT", offsetMinutes: 1440 }),
        expect.objectContaining({ kind: "ASSESSMENT", offsetMinutes: 120 }),
        expect.objectContaining({ kind: "INTERVIEW", offsetMinutes: 1440 }),
        expect.objectContaining({ kind: "INTERVIEW", offsetMinutes: 120 }),
        expect.objectContaining({ kind: "COUNSELLING", offsetMinutes: 1440 }),
        expect.objectContaining({ kind: "FEE_DISCUSSION", offsetMinutes: 1440 }),
        expect.objectContaining({ kind: "OFFER_EXPIRY", offsetMinutes: 4320 }),
        expect.objectContaining({ kind: "OFFER_EXPIRY", offsetMinutes: 1440 }),
      ]),
    );
    const missing = missingDefaultReminderRules([
      { reminder_kind: "ASSESSMENT", reminder_offset_minutes: 1440 },
    ]);
    expect(missing.some((r) => r.kind === "ASSESSMENT" && r.offsetMinutes === 1440)).toBe(false);
    expect(missing.some((r) => r.kind === "OFFER_EXPIRY" && r.offsetMinutes === 4320)).toBe(true);
  });

  it("seeds P0 automation rules without selection/score risk policies", () => {
    const keys = ADMISSION_DEFAULT_AUTOMATION_RULES.map((r) => r.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "APPLICATION_CREATED:EMAIL:APPLICANT:LEAD_CONVERSION",
        "LEAD_ASSIGNED:EMAIL:ASSIGNED_COUNSELLOR",
        "APPLICATION_SUBMITTED:EMAIL:APPLICANT",
        "APPLICATION_DOCUMENTS_REQUIRED:EMAIL:APPLICANT",
        "DOCUMENT_REJECTED:EMAIL:APPLICANT",
        "COUNSELLOR_DISCUSSION_SCHEDULED:EMAIL:APPLICANT",
        "FEE_DISCUSSION_SCHEDULED:EMAIL:APPLICANT",
        "OFFER_ISSUED:EMAIL:APPLICANT",
        "OFFER_ACCEPTED:EMAIL:APPLICANT:CONFIRMATION_PENDING",
        "ADMISSION_CONFIRMED:EMAIL:APPLICANT",
        "STUDENT_HANDOVER_COMPLETED:EMAIL:APPLICANT",
      ]),
    );
    expect(keys.join(" ")).not.toMatch(/SELECTION_|ASSESSMENT_PASSED|ASSESSMENT_FAILED/);
    expect(ADMISSION_DEFAULT_AUTOMATION_RULES.filter((r) => r.eventType === "APPLICATION_CREATED"))
      .toEqual([expect.objectContaining({ conditions: { converted_from_lead: true }, enabled: false })]);
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.find(
        (r) => r.key === "LEAD_ASSIGNED:EMAIL:ASSIGNED_COUNSELLOR",
      )?.enabled,
    ).toBe(false);
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.find(
        (r) => r.key === "APPLICATION_SUBMITTED:EMAIL:APPLICANT",
      )?.enabled ?? true,
    ).toBe(true);
    expect(keys).not.toContain("LEAD_CREATED:EMAIL:LEAD");
    expect(missingDefaultAutomationRules(new Set(keys))).toEqual([]);
  });

  it("MET/PI invitation wording uses Round 1 / Round 2 labels", () => {
    const met = ADMISSION_DEFAULT_TEMPLATES.find((t) => t.code === "MET_INVITATION")!;
    const pi = ADMISSION_DEFAULT_TEMPLATES.find((t) => t.code === "INTERVIEW_INVITATION_STUDENT")!;
    expect(met.subject + met.bodyText).toMatch(/Round 1/);
    expect(pi.subject + pi.bodyText).toMatch(/Round 2/);
  });
});

describe("vendor auth failure threshold", () => {
  it("suppresses alerts until threshold then fires once", () => {
    resetVendorAuthFailureBucketsForTests();
    const key = "inst:integration";
    for (let i = 1; i < VENDOR_AUTH_FAILURE_THRESHOLD; i += 1) {
      expect(recordVendorAuthFailureAndShouldAlert(key).shouldAlert).toBe(false);
    }
    expect(recordVendorAuthFailureAndShouldAlert(key).shouldAlert).toBe(true);
    // Counter resets after fire — next failures are suppressed again.
    expect(recordVendorAuthFailureAndShouldAlert(key).shouldAlert).toBe(false);
  });
});
