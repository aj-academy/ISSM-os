import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanSendStudentRecordEmail,
  assertCanWriteCustomEmailContent,
  isRestrictedStudentEmailTemplateCode,
  resolveStudentCommunicationCapabilities,
} from "@/lib/admissions/student-communication-permissions";
import { resolveStudentEmailSchedule } from "@/lib/admissions/student-email-schedule";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("student communication permissions", () => {
  it("denies non-counsellor staff without Lead Ops by default", () => {
    const caps = resolveStudentCommunicationCapabilities({ canManageLeadOps: false });
    expect(caps.canSendStudentRecordEmail).toBe(false);
    expect(caps.canScheduleStudentRecordEmail).toBe(false);
    expect(caps.canWriteCustomEmailContent).toBe(false);
    expect(caps.canRunBulkEmailCampaigns).toBe(false);
    expect(() => assertCanSendStudentRecordEmail(caps)).toThrow(AppError);
  });

  it("allows assigned counsellors to send approved templates but not custom/schedule/bulk by default", () => {
    const caps = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      isAdmissionsCounsellor: true,
    });
    expect(caps.canSendStudentRecordEmail).toBe(true);
    expect(caps.canUseApprovedEmailTemplates).toBe(true);
    expect(caps.canWriteCustomEmailContent).toBe(false);
    expect(caps.canScheduleStudentRecordEmail).toBe(false);
    expect(caps.canRunBulkEmailCampaigns).toBe(false);
    expect(() => assertCanWriteCustomEmailContent(caps)).toThrow(AppError);
  });

  it("allows Lead Ops send and schedule but keeps custom content and bulk deny-by-default", () => {
    const caps = resolveStudentCommunicationCapabilities({ canManageLeadOps: true });
    expect(caps.canSendStudentRecordEmail).toBe(true);
    expect(caps.canUseApprovedEmailTemplates).toBe(true);
    expect(caps.canScheduleStudentRecordEmail).toBe(true);
    expect(caps.canWriteCustomEmailContent).toBe(false);
    expect(caps.canRunBulkEmailCampaigns).toBe(false);
    expect(caps.canSendSelectedStudentGroupEmail).toBe(false);
    expect(() => assertCanWriteCustomEmailContent(caps)).toThrow(AppError);
  });

  it("marks official offer and admission templates as restricted", () => {
    expect(isRestrictedStudentEmailTemplateCode("OFFER_ISSUED")).toBe(true);
    expect(isRestrictedStudentEmailTemplateCode("ADMISSION_CONFIRMED")).toBe(true);
    expect(isRestrictedStudentEmailTemplateCode("DOCUMENTS_REQUIRED")).toBe(false);
  });

  it("resolves the recipient on the server and keeps Auth provisioning untouched", () => {
    const service = read("src/server/services/admissions/communications/student-record-email.ts");
    const jobs = read("src/server/services/admissions/communications/jobs.ts");
    const composer = read("src/components/admissions/student-email-composer.tsx");
    const provision = read("src/server/services/user-provisioning/provision.ts");
    expect(service).toContain("customEmail: null");
    expect(service).toContain("idempotencyKey");
    expect(jobs).toContain("never trust a client-supplied recipient");
    // Template mode never uses a freeform type=email recipient field.
    expect(composer).not.toContain("type=\"email\"");
    expect(composer).toContain("Recipient is resolved from the student record on the server.");
    expect(provision).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(provision).not.toMatch(/admin\.createUser\s*\(/);
  });

  it("does not treat a missing schedule as send-now and uses the institution timezone", () => {
    const now = Date.parse("2026-10-21T12:00:00.000Z");
    expect(
      resolveStudentEmailSchedule({
        mode: "SEND_NOW",
        civilDateTime: "2026-10-22T09:30",
        timeZone: "Asia/Kolkata",
        nowMs: now,
      }),
    ).toBeNull();
    expect(() =>
      resolveStudentEmailSchedule({
        mode: "SCHEDULE",
        civilDateTime: "",
        timeZone: "Asia/Kolkata",
        nowMs: now,
      }),
    ).toThrow(AppError);
    expect(() =>
      resolveStudentEmailSchedule({
        mode: "SCHEDULE",
        civilDateTime: "2026-10-22T09:30:00.000Z",
        timeZone: "Asia/Kolkata",
        nowMs: now,
      }),
    ).toThrow(AppError);
    const iso = resolveStudentEmailSchedule({
      mode: "SCHEDULE",
      civilDateTime: "2026-10-22T09:30",
      timeZone: "Asia/Kolkata",
      nowMs: now,
    });
    expect(iso).toBe("2026-10-22T04:00:00.000Z");
  });

  it("wires template and custom composers into Lead Desk and Application detail", () => {
    const lead = read("src/components/admissions/lead-crm-workspace.tsx");
    const application = read("src/components/admissions/application-detail.tsx");
    expect(lead).toContain("StudentEmailComposer");
    expect(lead).toContain("ManualEmailComposer");
    expect(lead).toContain('stage="LEAD"');
    expect(application).toContain("StudentEmailComposer");
    expect(application).toContain("ManualEmailComposer");
    expect(application).toContain('openStudentEmail("APPLICATION")');
    const composer = read("src/components/admissions/student-email-composer.tsx");
    expect(composer).toContain("institution timezone");
    expect(composer).toContain('formData.set("mode"');
    expect(composer).toContain("no email address");
    expect(composer).not.toContain("toISOString()");
  });
});
