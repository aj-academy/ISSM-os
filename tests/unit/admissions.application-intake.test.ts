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
    expect(provider).toContain("OFFERING_CODE_UNSUPPORTED");
    expect(provider).toContain("AMBIGUOUS_PROGRAMME_OFFERING");
    expect(route).toContain("processWebsiteApplicationApi");
    expect(route).toContain("x-issm-application-key");
    expect(docs).toContain("external_submission_id");
    expect(docs).toContain("OFFERING_CODE_UNSUPPORTED");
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
    expect(metLib).toContain("MET_RUNNER_READY = false");
    expect(metService).toContain('from "@/lib/admissions/met-tests"');
    expect(migration).toContain("admission_forms");
    expect(migration).toContain("admission_met_tests");
    expect(migration).toContain("admission_application_intake_receipts");
  });

  it("wires applications command UI and public form route", () => {
    const workspace = read("src/components/admissions/applications-workspace.tsx");
    const publicForm = read("src/app/forms/[slug]/page.tsx");
    const importPage = read("src/app/(protected)/admissions/applications/import/page.tsx");
    expect(workspace).toContain("New / Submitted");
    expect(workspace).toContain("Documents Pending");
    expect(workspace).toContain("MET Pending");
    expect(workspace).toContain("Create Form");
    expect(workspace).toContain("Import Applications");
    expect(workspace).toContain("getApplicationJourney");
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
