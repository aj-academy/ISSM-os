import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { evaluateWebsiteApplicationPayment } from "@/lib/admissions/website-application-contract";
import {
  isDuplicateIdentityMismatch,
  maskDuplicateEmail,
  maskDuplicateMobile,
} from "@/server/services/admissions/lead-duplicate-inbox";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions application intake orchestration", () => {
  it("defines a single canonical intake service with all channels", () => {
    const intake = read("src/server/services/admissions/application-intake.ts");
    expect(intake).toContain("processAdmissionApplicationIntake");
    expect(intake).toContain("EXTERNAL_WEBSITE");
    expect(intake).toContain("PUBLIC_FORM");
    expect(intake).toContain("STAFF_MANUAL");
    expect(intake).toContain("BULK_IMPORT");
    expect(intake).toContain("STUDENT_PORTAL");
    expect(intake).toContain("WEBSITE");
    expect(intake).toContain("STAFF_ASSISTED");
    expect(intake).toMatch(/Does NOT overwrite lead acquisition source/);
  });

  it("keeps application status limited to DRAFT/SUBMITTED/CANCELLED", () => {
    const intake = read("src/server/services/admissions/application-intake.ts");
    expect(intake).toContain('"DRAFT"');
    expect(intake).toContain('"SUBMITTED"');
    expect(intake).toContain('"CANCELLED"');
    expect(intake).not.toContain("ELIGIBLE");
    expect(intake).not.toContain("INTERVIEW_PENDING");
  });

  it("exposes secure website application API with idempotency", () => {
    const provider = read(
      "src/server/services/admissions/providers/website-application-api.ts",
    );
    const route = read(
      "src/app/api/public/admissions/applications/[institutionId]/route.ts",
    );
    const docs = read("docs/admissions-website-application-api.md");
    expect(provider).toContain("processWebsiteApplicationApi");
    expect(provider).toContain("idempotencyKey");
    expect(provider).toContain("EXTERNAL_WEBSITE");
    expect(provider).not.toContain("OFFERING_CODE_UNSUPPORTED");
    expect(provider).toContain("resolveOfferingForInstitution");
    expect(provider).toContain("saveAdmissionApplicationIntakeReceipt");
    expect(provider).toContain("FAILED_MAPPING");
    expect(route).toContain("processWebsiteApplicationApi");
    expect(route).toContain("x-issm-application-key");
    expect(docs).toContain("external_submission_id");
    expect(docs).toContain("offering_code");
    expect(docs).toContain("admission_external_code_maps");
    expect(docs).not.toContain("OFFERING_CODE_UNSUPPORTED");
  });

  it("wires manual create, import, mapping UI and intake inbox", () => {
    const workspace = read("src/components/admissions/applications-workspace.tsx");
    const importUi = read("src/components/admissions/application-import-workspace.tsx");
    const importAction = read("src/server/actions/admissions-application-intake.ts");
    const integrations = read("src/components/admissions/integration-connection-panel.tsx");
    const inbox = read("src/server/services/admissions/application-intake-inbox.ts");
    const inboxPage = read(
      "src/app/(protected)/admissions/applications/intake-inbox/page.tsx",
    );
    expect(workspace).toContain("createManualApplicationIntakeAction");
    expect(workspace).not.toContain("createApplicationAction");
    expect(importUi).toContain('import("xlsx")');
    expect(importUi).toContain("file.text()");
    expect(importUi).not.toContain("NOT YET SUPPORTED");
    expect(importAction).toContain("admission_application_import_batches");
    expect(importAction).toContain("allowMissingEmail: true");
    expect(integrations).toContain("saveFieldMappingsAction");
    expect(inbox).toContain("processAdmissionApplicationIntake");
    expect(inbox).toContain("retryReceiptId");
    expect(inboxPage).toContain("AdmissionsApplicationIntakeInbox");
  });

  it("separates form engine from MET assessment engine", () => {
    const forms = read("src/server/services/admissions/application-forms.ts");
    const metLib = read("src/lib/admissions/met-tests.ts");
    const metService = read("src/server/services/admissions/met-tests.ts");
    const migration = read(
      "supabase/migrations/20261004210000_admissions_application_intake_orchestration.sql",
    );
    expect(forms).toContain("submitPublicForm");
    expect(forms).toContain("PUBLIC_FORM");
    // Runner is live only because the page, services, actions and send flow exist.
    expect(metLib).toContain("MET_RUNNER_READY = true");
    expect(read("src/app/met/[token]/page.tsx")).toContain("MetRunner");
    expect(read("src/components/admissions/met-runner.tsx")).toContain("startMetAttemptAction");
    expect(read("src/server/services/admissions/met-runner.ts")).toContain(
      "resolveMetAttemptByToken",
    );
    expect(read("src/server/actions/admissions-met-runner.ts")).toContain("sendMetAttemptAction");
    expect(read("src/components/admissions/application-met-panel.tsx")).toContain(
      "sendMetAttemptAction",
    );
    expect(read("src/components/admissions/application-met-panel.tsx")).toContain(
      "Generate secure link",
    );
    expect(metService).toContain('from "@/lib/admissions/met-tests"');
    expect(migration).toContain("admission_forms");
    expect(migration).toContain("admission_met_tests");
    expect(migration).toContain("admission_application_intake_receipts");
  });

  it("wires applications command UI and public form route", () => {
    const workspace = read("src/components/admissions/applications-workspace.tsx");
    const publicForm = read("src/app/forms/[slug]/page.tsx");
    const importPage = read("src/app/(protected)/admissions/applications/import/page.tsx");
    // Operations redesign: health + reached funnel + workload; intake under menu.
    expect(workspace).toContain("Reached funnel");
    expect(workspace).toContain("Current workload");
    expect(workspace).toContain('label: "Active"');
    expect(workspace).toContain("applications-insights-toggle");
    expect(workspace).toContain("Intake");
    // Online Forms moved to admissions sidebar on main; do not assert `${BASE}/forms` here.
    // Dedicated coverage: admissions.application-forms.nav.test.ts / applications.ui.test.ts.
    expect(workspace).toContain("${BASE}/import");
    expect(workspace).toContain("${BASE}/intake-inbox");
    expect(workspace).toContain("/admissions/integrations");
    expect(publicForm).toContain("PublicAdmissionForm");
    expect(importPage).toContain("AdmissionsApplicationImportWorkspace");
  });

  it("schedules interviews through communications engine, not mailto", () => {
    const actions = read("src/server/actions/admissions-interviews.ts");
    const panel = read("src/components/admissions/application-interview-panel.tsx");
    expect(actions).toContain("scheduleInterviewAndSendAction");
    expect(actions).toContain("createManualJob");
    expect(actions).toContain("resolveInterviewInvitationTemplateId");
    expect(actions).toContain("ASSIGNED_COUNSELLOR");
    expect(actions).not.toContain("mailto:");
    expect(panel).toContain("Schedule & Send");
    expect(panel).toContain('name="templateId"');
    expect(panel).not.toContain("mailto:");
  });

  it("supports direct paid application creation without artificial lead creation", () => {
    const intake = read("src/server/services/admissions/application-intake.ts");
    const provider = read(
      "src/server/services/admissions/providers/website-application-api.ts",
    );
    expect(intake).toContain("tryLinkMatchingOpenLeadToApplication");
    expect(intake).toContain("Never creates an artificial lead when none exists");
    expect(intake).not.toContain("admissions_intake_resolve_and_create_lead");
    expect(intake).toContain("APPLICATION_FEE_PAID");
    expect(provider).toContain("evaluateWebsiteApplicationPayment");
    expect(provider).toContain("PAYMENT_NOT_VERIFIED");
  });

  it("evaluates payment verification strictly and never marks unpaid/failed submissions PAID", () => {
    // 1. Verified Camspay RC111 payment
    const verified = evaluateWebsiteApplicationPayment({
      external_submission_id: "ISSMAPPREG202611231200001111",
      payment_status: "captured",
      camspay_status_code: "RC111",
      amount_paid: "999.00",
      camspay_ref: "CAMS-REF-998877",
      bank_ref_no: "BANK-REF-112233",
    });
    expect(verified.allowed).toBe(true);
    expect(verified.verified).toBe(true);
    expect(verified.status).toBe("PAID");
    expect(verified.paymentReference).toBe("CAMS-REF-998877");
    expect(verified.bankRefNo).toBe("BANK-REF-112233");
    expect(verified.amountPaid).toBe("999.00");

    // 2. Payment failure callback (Camspay non-RC111)
    const failedGateway = evaluateWebsiteApplicationPayment({
      external_submission_id: "ISSMAPPREG202611231200002222",
      camspay_status_code: "FAILURE",
      amount_paid: "999.00",
    });
    expect(failedGateway.allowed).toBe(false);
    expect(failedGateway.verified).toBe(false);
    expect(failedGateway.status).toBe("FAILED");
    expect(failedGateway.reason).toBe("PAYMENT_NOT_VERIFIED");

    // 3. Explicit unpaid / pending status
    const pendingStatus = evaluateWebsiteApplicationPayment({
      external_submission_id: "ISSMAPPREG202611231200003333",
      payment_status: "pending",
    });
    expect(pendingStatus.allowed).toBe(false);
    expect(pendingStatus.verified).toBe(false);
    expect(pendingStatus.reason).toBe("PAYMENT_NOT_VERIFIED");

    // 4. Invalid / non-positive amount on verified callback
    const zeroAmount = evaluateWebsiteApplicationPayment({
      payment_status: "captured",
      camspay_status_code: "RC111",
      amount_paid: "0",
    });
    expect(zeroAmount.allowed).toBe(false);
    expect(zeroAmount.verified).toBe(false);
    expect(zeroAmount.reason).toBe("INVALID_PAYMENT_AMOUNT");

    // 5. Generic submission without gateway fields is never marked PAID
    const unverified = evaluateWebsiteApplicationPayment({
      external_submission_id: "generic-sub-1",
    });
    expect(unverified.allowed).toBe(true);
    expect(unverified.verified).toBe(false);
    expect(unverified.status).toBe("UNVERIFIED");
  });

  it("flags duplicate enquiries for identity review when name differs on same mobile/email", () => {
    expect(
      isDuplicateIdentityMismatch({
        incomingFirstName: "Birthmark",
        incomingLastName: "Brahma",
        existingFirstName: "anand",
        existingLastName: "kumar",
      }),
    ).toBe(true);

    expect(
      isDuplicateIdentityMismatch({
        incomingFirstName: "Guru",
        incomingLastName: "Prashanth",
        existingFirstName: "guru",
        existingLastName: "Prashanth",
      }),
    ).toBe(false);

    expect(maskDuplicateMobile("8122013196")).toBe("812****96");
    expect(maskDuplicateEmail("birthmarkbrahma@gmail.com")).toBe("b***@gmail.com");

    const dupUi = read("src/components/admissions/duplicate-inbox-workspace.tsx");
    expect(dupUi).toContain("Identity Review: Name Differs");
    expect(dupUi).toContain("Mark Reviewed");
    expect(dupUi).toContain("Open Existing Lead");
    expect(dupUi).toContain("resolveDuplicateSubmissionAction");
  });
});
