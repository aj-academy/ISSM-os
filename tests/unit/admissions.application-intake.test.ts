import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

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
    expect(workspace).toContain("Active in journey");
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
});
