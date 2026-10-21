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

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("student communication permissions", () => {
  it("denies counsellors by default", () => {
    const caps = resolveStudentCommunicationCapabilities({ canManageLeadOps: false });
    expect(caps.canSendStudentRecordEmail).toBe(false);
    expect(caps.canScheduleStudentRecordEmail).toBe(false);
    expect(caps.canWriteCustomEmailContent).toBe(false);
    expect(caps.canRunBulkEmailCampaigns).toBe(false);
    expect(() => assertCanSendStudentRecordEmail(caps)).toThrow(AppError);
  });

  it("allows Lead Ops send and schedule but not custom content or bulk", () => {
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
    expect(composer).not.toContain("type=\"email\"");
    expect(composer).toContain("cannot be replaced");
    expect(provision).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(provision).not.toMatch(/admin\.createUser\s*\(/);
  });

  it("wires the same composer into Lead Desk and Application detail", () => {
    const lead = read("src/components/admissions/lead-crm-workspace.tsx");
    const application = read("src/components/admissions/application-detail.tsx");
    expect(lead).toContain("StudentEmailComposer");
    expect(lead).toContain('stage="LEAD"');
    expect(application).toContain("StudentEmailComposer");
    expect(application).toContain('stage="APPLICATION"');
  });
});
