import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ADMISSION_DEFAULT_AUTOMATION_RULES } from "@/lib/admissions/communications/default-automation-rules";
import { ADMISSION_DEFAULT_TEMPLATES } from "@/lib/admissions/communications/default-templates";
import { ADMISSION_DOMAIN_EVENT_TYPES, ADMISSION_REMINDER_KINDS } from "@/lib/admissions/domain-event-policy";

const root = resolve(process.cwd());
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("phase-1 P0 gap closures (invariants)", () => {
  it("OFFER_ACCEPTED may queue confirmation-pending but never ADMISSION_CONFIRMED", () => {
    const offerAccepted = ADMISSION_DEFAULT_AUTOMATION_RULES.filter(
      (rule) => rule.eventType === "OFFER_ACCEPTED",
    );
    expect(offerAccepted.length).toBeGreaterThan(0);
    expect(offerAccepted.every((rule) => rule.templateCode === "ADMISSION_CONFIRMATION_PENDING")).toBe(
      true,
    );
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.some(
        (rule) =>
          rule.eventType === "OFFER_ACCEPTED" && rule.templateCode === "ADMISSION_CONFIRMED",
      ),
    ).toBe(false);

    const confirmed = ADMISSION_DEFAULT_AUTOMATION_RULES.filter(
      (rule) => rule.templateCode === "ADMISSION_CONFIRMED",
    );
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]?.eventType).toBe("ADMISSION_CONFIRMED");
  });

  it("STUDENT_ONBOARDING only binds to STUDENT_HANDOVER_COMPLETED", () => {
    const onboarding = ADMISSION_DEFAULT_AUTOMATION_RULES.filter(
      (rule) => rule.templateCode === "STUDENT_ONBOARDING",
    );
    expect(onboarding).toHaveLength(1);
    expect(onboarding[0]?.eventType).toBe("STUDENT_HANDOVER_COMPLETED");
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.some((rule) =>
        ["STUDENT_HANDOVER_FAILED", "STUDENT_HANDOVER_NEEDS_REVIEW"].includes(rule.eventType),
      ),
    ).toBe(false);
  });

  it("DOCUMENTS_REQUIRED is driven by APPLICATION_DOCUMENTS_REQUIRED, not every APPLICATION_SUBMITTED", () => {
    const submitRules = ADMISSION_DEFAULT_AUTOMATION_RULES.filter(
      (rule) => rule.eventType === "APPLICATION_SUBMITTED",
    );
    expect(submitRules.every((rule) => rule.templateCode !== "DOCUMENTS_REQUIRED")).toBe(true);
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.some(
        (rule) =>
          rule.eventType === "APPLICATION_DOCUMENTS_REQUIRED" &&
          rule.templateCode === "DOCUMENTS_REQUIRED",
      ),
    ).toBe(true);
    expect(ADMISSION_DOMAIN_EVENT_TYPES).toContain("APPLICATION_DOCUMENTS_REQUIRED");
  });

  it("confirmation-pending copy is safe (no Action Required / no admission confirmed)", () => {
    const pending = ADMISSION_DEFAULT_TEMPLATES.find(
      (t) => t.code === "ADMISSION_CONFIRMATION_PENDING",
    )!;
    const blob = `${pending.subject}\n${pending.bodyText}`;
    expect(blob).not.toMatch(/Action Required/i);
    expect(blob).toMatch(/not yet confirmed/i);
    expect(blob).not.toMatch(/has been officially confirmed/i);
  });

  it("counselling and fee reminders use SCHEDULED anchors and new kinds", () => {
    expect(ADMISSION_REMINDER_KINDS).toEqual(
      expect.arrayContaining(["COUNSELLING", "FEE_DISCUSSION"]),
    );
    const reminders = read("src/server/services/admissions/communications/reminders.ts");
    expect(reminders).toContain('activeStatus: "SCHEDULED"');
    expect(reminders).toContain("admission_counsellor_discussions");
    expect(reminders).toContain("admission_fee_discussions");
    expect(reminders).toContain("COUNSELLING:");
    expect(reminders).toContain("FEE_DISCUSSION:");
  });

  it("migration adds scheduling fields without rewriting applied migrations", () => {
    const migration = read(
      "supabase/migrations/20261009160000_admissions_comm_phase1_scheduling.sql",
    );
    expect(migration).toContain("scheduled_at timestamptz");
    expect(migration).toContain("'SCHEDULED'");
    expect(migration).toContain("COUNSELLOR_DISCUSSION_SCHEDULED");
    expect(migration).toContain("FEE_DISCUSSION_SCHEDULED");
    expect(migration).toContain("APPLICATION_DOCUMENTS_REQUIRED");
    expect(migration).toContain("'COUNSELLING'");
    expect(migration).toContain("'FEE_DISCUSSION'");
  });

  it("wires documents-required emit after application submit paths", () => {
    const student = read("src/server/services/admissions/student-application.ts");
    const intake = read("src/server/services/admissions/application-intake.ts");
    const docs = read("src/server/services/admissions/document-requests.ts");
    expect(docs).toContain("maybeEmitDocumentsRequiredAfterSubmission");
    expect(student).toContain("maybeEmitDocumentsRequiredAfterSubmission");
    expect(intake).toContain("maybeEmitDocumentsRequiredAfterSubmission");
  });

  it("vendor batch summary is wired exactly-once via finalize + unique upsert", () => {
    const ack = read("src/server/services/admissions/vendor-acknowledgements.ts");
    const worker = read("src/app/api/internal/admissions-vendor-ack-worker/route.ts");
    expect(ack).toContain("maybeFinalizeVendorBatchAcknowledgement");
    expect(ack).toContain("finalizePendingVendorBatchAcknowledgements");
    expect(ack).toContain("vendor-ack:batch:");
    expect(ack).toContain("BATCH_SUMMARY");
    expect(worker).toContain("finalizePendingVendorBatchAcknowledgements");
  });

  it("staff communication terminal failure alert has recursion guard and retry-exhaustion gate", () => {
    const worker = read("src/server/services/admissions/communications/worker.ts");
    const alerts = read(
      "src/server/services/admissions/communications/staff-operational-alerts.ts",
    );
    expect(worker).toContain("maybeAlertTerminalCommunicationFailure");
    expect(worker).toContain("staff-ops-alert:");
    expect(worker).toContain("ATTEMPTS_EXHAUSTED");
    expect(alerts).toContain("notifyStaffCommunicationJobTerminalFailure");
    expect(alerts).toContain("staff-ops-alert");
  });

  it("wires handover / intake / vendor-ack backlog staff alerts", () => {
    const handover = read("src/server/services/admissions/student-handover.ts");
    const ack = read("src/server/services/admissions/vendor-acknowledgements.ts");
    const worker = read("src/app/api/internal/admissions-vendor-ack-worker/route.ts");
    expect(handover).toContain("notifyStaffHandoverNeedsAttention");
    expect(ack).toContain("notifyStaffCriticalIntakeFailure");
    expect(ack).toContain("notifyVendorProcessingFailure");
    expect(ack).toContain("scanVendorAckBacklogAndAlert");
    expect(worker).toContain("scanVendorAckBacklogAndAlert");
  });

  it("auth failure threshold is wired on public API auth failures", () => {
    const website = read("src/server/services/admissions/providers/website-api.ts");
    const shiksha = read("src/server/services/admissions/providers/shiksha.ts");
    expect(website).toContain("notifyVendorAuthFailureThreshold");
    expect(shiksha).toContain("notifyVendorAuthFailureThreshold");
  });

  it("does not install WhatsApp default automation rules", () => {
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.every(
        (rule) =>
          rule.recipientType === "APPLICANT" ||
          rule.recipientType === "ASSIGNED_COUNSELLOR" ||
          rule.recipientType === "LEAD",
      ),
    ).toBe(true);
    expect(
      ADMISSION_DEFAULT_AUTOMATION_RULES.some(
        (rule) =>
          rule.eventType === "LEAD_ASSIGNED" &&
          rule.recipientType === "ASSIGNED_COUNSELLOR" &&
          rule.templateCode === "LEAD_ASSIGNED_COUNSELLOR",
      ),
    ).toBe(true);
    const blob = ADMISSION_DEFAULT_AUTOMATION_RULES.map((r) => r.key).join("\n");
    expect(blob).not.toMatch(/WHATSAPP/i);
  });
});
