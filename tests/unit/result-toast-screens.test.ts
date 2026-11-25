import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clickConfirmKind } from "@/lib/feedback/click-confirm";

const screens = [
  "src/components/academic-assessments/academic-question-builder.tsx",
  "src/components/admissions/academic-handover-mapping-panel.tsx",
  "src/components/admissions/admission-cancellation-form.tsx",
  "src/components/admissions/application-admission-panel.tsx",
  "src/components/admissions/application-assessment-panel.tsx",
  "src/components/admissions/application-counsellor-panel.tsx",
  "src/components/admissions/application-detail.tsx",
  "src/components/admissions/application-documents-panel.tsx",
  "src/components/admissions/application-eligibility-panel.tsx",
  "src/components/admissions/application-fee-panel.tsx",
  "src/components/admissions/application-form-editor.tsx",
  "src/components/admissions/application-forms-workspace.tsx",
  "src/components/admissions/application-intake-inbox.tsx",
  "src/components/admissions/application-interview-panel.tsx",
  "src/components/admissions/application-offer-panel.tsx",
  "src/components/admissions/application-selection-panel.tsx",
  "src/components/admissions/application-student-handover-panel.tsx",
  "src/components/admissions/applications-workspace.tsx",
  "src/components/admissions/awarding-universities-setup-panel.tsx",
  "src/components/admissions/crm-work-queue-workspace.tsx",
  "src/components/admissions/documents-setup-panel.tsx",
  "src/components/admissions/eligibility-assessment-setup-panel.tsx",
  "src/components/admissions/intake-history-workspace.tsx",
  "src/components/admissions/integration-connection-panel.tsx",
  "src/components/admissions/integration-detail-workspace.tsx",
  "src/components/admissions/interview-detail-workspace.tsx",
  "src/components/admissions/interview-setup-panel.tsx",
  "src/components/admissions/lead-assign-dialog.tsx",
  "src/components/admissions/lead-assignment-setup-panel.tsx",
  "src/components/admissions/lead-import-batch-detail.tsx",
  "src/components/admissions/lead-imports-workspace.tsx",
  "src/components/admissions/lead-sources-setup-panel.tsx",
  "src/components/admissions/met-test-editor.tsx",
  "src/components/admissions/met-tests-workspace.tsx",
  "src/components/admissions/offering-universities-setup-panel.tsx",
  "src/components/admissions/setup-workspace.tsx",
  "src/components/admissions/staff-communication-permissions.tsx",
  "src/components/admissions/team-workspace.tsx",
  "src/components/admissions/whatsapp/whatsapp-inbox-workspace.tsx",
  "src/components/admissions/whatsapp-manual-composer.tsx",
  "src/components/placement/assessment-workspace.tsx",
  "src/components/placement/company-workspace.tsx",
  "src/components/placement/drive-workspace.tsx",
  "src/components/placement/eligibility-workspace.tsx",
  "src/components/placement/interview-workspace.tsx",
  "src/components/placement/joinings-workspace.tsx",
  "src/components/placement/offers-joining-simplified-workspace.tsx",
  "src/components/placement/offers-joining-workspace.tsx",
  "src/components/placement/offers-workspace.tsx",
  "src/components/placement/placement-modal.tsx",
  "src/components/vendor-portal/import-form.tsx",
  "src/components/vendor-portal/submit-lead-form.tsx",
];

const authScreens = [
  "src/components/auth/forgot-password-form.tsx",
  "src/components/auth/login-form.tsx",
  "src/components/auth/reset-password-form.tsx",
  "src/components/vendor-portal/vendor-forgot-form.tsx",
  "src/components/vendor-portal/vendor-login-form.tsx",
];

function read(path: string) {
  return readFileSync(path, "utf8");
}

describe("result toast screen wiring", () => {
  it("toasts every useActionState on the mutation screens and leaves auth forms alone", () => {
    expect(screens).toHaveLength(52);
    for (const screen of screens) {
      const source = read(screen);
      const states = source.match(/useActionState\(/g)?.length ?? 0;
      const toasts = source.match(/useActionResultToast\(/g)?.length ?? 0;
      expect(states, screen).toBeGreaterThan(0);
      expect(toasts, screen).toBe(states);
    }
    for (const screen of authScreens) {
      expect(read(screen)).not.toContain("useActionResultToast");
    }
  });

  it("keeps specialized dialogs and does not confirm an inline question edit", () => {
    const editor = read("src/components/admissions/application-form-editor.tsx");
    expect(editor).toContain('title="Leave form editor?"');
    const saveExit = editor.slice(editor.indexOf("Save & Exit") - 500, editor.indexOf("Save & Exit"));
    expect(saveExit).toContain("runLockedSave(saveAll)");
    expect(saveExit).not.toContain("ask(");
    expect(editor).toContain('data-issm-click="off"');
    expect(
      clickConfirmKind({
        type: "button",
        ariaLabel: "Edit question 1",
        dataIssmClick: "off",
      }),
    ).toBeNull();

    const met = read("src/components/admissions/met-test-editor.tsx");
    const publishAt = met.indexOf('title: "Publish this assessment?"');
    expect(publishAt).toBeGreaterThan(0);
    expect(met.slice(publishAt, publishAt + 700)).not.toContain("data-issm-confirm");
    expect(met.slice(publishAt, publishAt + 700)).toContain("report(");
    expect(met).toContain('data-issm-confirm="save" action={saveAction}');

    const documents = read("src/components/admissions/application-documents-panel.tsx");
    expect(documents).toContain('title: "Remove document?"');
    expect(documents).toContain("report(result)");

    const setup = read("src/components/admissions/setup-workspace.tsx");
    expect(setup).toContain('title: "Archive this record?"');
    expect(setup).toContain("report(result)");
  });

  it("rejects an empty question prompt before the save confirmation", () => {
    for (const screen of [
      "src/components/academic-assessments/academic-question-builder.tsx",
      "src/components/admissions/met-test-editor.tsx",
    ]) {
      const source = read(screen);
      const check = source.indexOf("report({ ok: false, message: nextMessage })");
      expect(check, screen).toBeGreaterThan(0);
      const block = source.slice(check - 280, check + 80);
      expect(block).toContain("event.preventDefault()");
      expect(block).toContain('const nextMessage = "Each question needs a prompt."');
    }
  });
});
