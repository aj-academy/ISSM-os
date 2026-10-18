import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSIONS_AUDIT_ACTIONS,
  ACADEMICS_AUDIT_ACTIONS,
  PLACEMENT_AUDIT_ACTIONS,
  actionsForCategory,
  auditActionLabel,
  categorizeAuditAction,
} from "@/lib/super-admin/audit-catalogue";
import {
  AUDIT_COVERAGE,
  highPriorityAuditGaps,
  mediumPriorityAuditGaps,
} from "@/lib/super-admin/audit-coverage";
import { sanitizeAuditRecord } from "@/lib/super-admin/audit-display";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Phase D2 — major action audit coverage", () => {
  const confirmations = read("src/server/services/admissions/admission-confirmations.ts");
  const applications = read("src/server/services/admissions/applications.ts");
  const leads = read("src/server/services/admissions/leads.ts");
  const assignment = read("src/server/services/admissions/lead-assignment.ts");
  const duplicates = read("src/server/services/admissions/lead-duplicate-inbox.ts");
  const handover = read("src/server/services/admissions/student-handover.ts");
  const registrations = read("src/server/services/placement/registrations.ts");
  const writeAudit = read("src/server/audit/write-audit.ts");
  const catalogue = read("src/lib/super-admin/audit-catalogue.ts");

  it("reuses canonical writeAuditLog (no parallel audit system)", () => {
    expect(writeAudit).toContain("export async function writeAuditLog");
    expect(writeAudit).toContain('from("audit_logs").insert');
    expect(writeAudit).toContain("stripSecrets");
    expect(writeAudit).toMatch(/password|token|service_role|secret/i);
    expect(confirmations).toContain('from "@/server/audit/write-audit"');
    expect(applications).toContain('from "@/server/audit/write-audit"');
    expect(duplicates).toContain('from "@/server/audit/write-audit"');
    expect(registrations).toContain('from "@/server/audit/write-audit"');
  });

  it("instruments Admissions confirmation after successful RPC only", () => {
    expect(confirmations).toContain('action: "ADMISSION_CONFIRMED"');
    expect(confirmations).toContain('action: "ADMISSION_CONFIRMATION_CANCELLED"');
    const confirmBlock = confirmations.slice(
      confirmations.indexOf("export async function confirmAdmission"),
      confirmations.indexOf("export async function cancelAdmissionConfirmation"),
    );
    expect(confirmBlock.indexOf("if (error) mapWriteError(error)")).toBeLessThan(
      confirmBlock.indexOf('action: "ADMISSION_CONFIRMED"'),
    );
    expect(ADMISSIONS_AUDIT_ACTIONS).toContain("ADMISSION_CONFIRMED");
  });

  it("instruments lead create/update/convert and assignment claim paths", () => {
    expect(leads).toContain('"LEAD_CREATED"');
    expect(leads).toContain('"LEAD_UPDATED"');
    expect(leads).toContain('"LEAD_CONVERTED"');
    expect(assignment).toContain('"LEAD_ASSIGNED"');
    expect(assignment).toContain('"LEAD_REASSIGNED"');
    expect(assignment).toContain("admissions_claim_unassigned_lead");
    expect(assignment).toContain("admissionLeadAuditSnapshot");
    // Engine claim now audits after CRM event
    const claimIdx = assignment.indexOf("export async function applyAssignmentToLead");
    const claimSlice = assignment.slice(claimIdx, claimIdx + 4500);
    expect(claimSlice).toContain('audit(ctx.session, "LEAD_ASSIGNED"');
  });

  it("instruments application create/submit/cancel and duplicate resolution", () => {
    expect(applications).toContain('"APPLICATION_CREATED"');
    expect(applications).toContain('"APPLICATION_SUBMITTED"');
    expect(applications).toContain('"APPLICATION_CANCELLED"');
    expect(applications).toContain('"APPLICATION_UPDATED"');
    expect(duplicates).toContain('action: "LEAD_DUPLICATE_RESOLVED"');
    expect(duplicates).toContain("existing_lead_id");
  });

  it("keeps handover completion on Academics intake + review audit", () => {
    expect(handover).toContain("STUDENT_HANDOVER_REVIEW_RESOLVED");
    expect(catalogue).toContain("STUDENT_INTAKE_ENROLLED");
    expect(ACADEMICS_AUDIT_ACTIONS).toContain("STUDENT_INTAKE_ENROLLED");
  });

  it("surfaces SQL assessment/marks/house/placement catalogues in filters", () => {
    expect(ACADEMICS_AUDIT_ACTIONS).toContain("ASSESSMENT_CREATE");
    expect(ACADEMICS_AUDIT_ACTIONS).toContain("MARKS_PUBLISH");
    expect(ACADEMICS_AUDIT_ACTIONS).toContain("STUDENT_HOUSE_ASSIGNED");
    expect(ACADEMICS_AUDIT_ACTIONS).toContain("TIMETABLE_CREATED");
    expect(PLACEMENT_AUDIT_ACTIONS).toContain("PLACEMENT_DRIVE_REGISTERED");
    expect(PLACEMENT_AUDIT_ACTIONS).toContain("PLACEMENT_OFFER_CREATED");
    expect(PLACEMENT_AUDIT_ACTIONS).toContain("PLACEMENT_OFFER_ACCEPTED");
    expect(PLACEMENT_AUDIT_ACTIONS).toContain("PLACEMENT_COMPANY_FORM_OPENED");
    expect(actionsForCategory("ACADEMICS")).toContain("ASSESSMENT_SCHEDULE");
    expect(actionsForCategory("PLACEMENT")).toContain("PLACEMENT_JOINING_CREATED");
  });

  it("records company-form open only when timestamp is newly written", () => {
    expect(registrations).toContain('action: "PLACEMENT_COMPANY_FORM_OPENED"');
    expect(registrations).toContain("recordedOpen");
    expect(registrations).toContain(".is(\"company_form_opened_at\", null)");
  });

  it("labels new events and categorizes by action prefix", () => {
    expect(auditActionLabel("ADMISSION_CONFIRMED")).toBe("Admission confirmed");
    expect(auditActionLabel("MARKS_PUBLISH")).toBe("Marks published");
    expect(auditActionLabel("PLACEMENT_DRIVE_REGISTERED")).toBe(
      "Candidate registered for drive",
    );
    expect(categorizeAuditAction({ action: "ADMISSION_CONFIRMED" })).toBe("ADMISSIONS");
    expect(categorizeAuditAction({ action: "ASSESSMENT_CREATE" })).toBe("ACADEMICS");
    expect(categorizeAuditAction({ action: "MARKS_SUBMIT" })).toBe("ACADEMICS");
    expect(categorizeAuditAction({ action: "PLACEMENT_OFFER_PUBLISHED" })).toBe("PLACEMENT");
    expect(categorizeAuditAction({ action: "STUDENT_HOUSE_ASSIGNED" })).toBe("ACADEMICS");
  });

  it("redacts secrets from audit metadata", () => {
    expect(
      sanitizeAuditRecord({
        status: "CONFIRMED",
        password: "x",
        access_token: "y",
        otp: "123456",
        nested: { service_role: "no", campus_id: "c1" },
      }),
    ).toEqual({ status: "CONFIRMED", nested: { campus_id: "c1" } });
  });

  it("closes HIGH and MEDIUM coverage gaps", () => {
    expect(highPriorityAuditGaps()).toEqual([]);
    expect(mediumPriorityAuditGaps()).toEqual([]);
    expect(AUDIT_COVERAGE.every((item) => item.status === "AUDITED")).toBe(true);
  });

  it("does not audit before error handling on confirmation cancel", () => {
    const cancelBlock = confirmations.slice(
      confirmations.indexOf("export async function cancelAdmissionConfirmation"),
      confirmations.indexOf("export async function getAdmissionCancellationContext"),
    );
    expect(cancelBlock.indexOf("if (error) mapWriteError(error)")).toBeLessThan(
      cancelBlock.indexOf('action: "ADMISSION_CONFIRMATION_CANCELLED"'),
    );
  });

  it("Phase D Audit Trail and Organization still present", () => {
    const auditPage = read("src/app/(protected)/super-admin/audit/page.tsx");
    const orgPage = read("src/app/(protected)/super-admin/organization/page.tsx");
    expect(auditPage).toContain("Audit Trail");
    expect(orgPage).toContain("Organization");
    expect(auditPage).not.toContain("writeAuditLog");
  });
});
