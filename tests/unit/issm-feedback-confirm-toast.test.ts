import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  confirmButtonLabelFor,
  confirmMessageFor,
  confirmTitleFor,
  isDestructiveConfirmAction,
} from "@/lib/feedback/confirm-copy";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("ISSM global confirm copy", () => {
  it("uses the required standard phrases", () => {
    expect(confirmMessageFor("SAVE")).toContain("save these changes");
    expect(confirmMessageFor("EDIT")).toContain("edit this record");
    expect(confirmMessageFor("UPDATE")).toContain("update this information");
    expect(confirmMessageFor("DELETE")).toContain("delete this record");
    expect(confirmMessageFor("BULK_DELETE")).toContain("delete these selected records");
    expect(confirmTitleFor("DELETE")).toBe("Delete record?");
    expect(confirmButtonLabelFor("SAVE")).toBe("Save");
    expect(isDestructiveConfirmAction("DELETE")).toBe(true);
    expect(isDestructiveConfirmAction("SAVE")).toBe(false);
  });

  it("appends record context and consequences", () => {
    const message = confirmMessageFor("DELETE", {
      recordLabel: "Jane Doe",
      consequence: "This cannot be undone.",
    });
    expect(message).toContain("Jane Doe");
    expect(message).toContain("This cannot be undone.");
  });
});

describe("ISSM feedback wiring", () => {
  it("mounts IssmFeedbackProvider on protected and vendor layouts", () => {
    expect(read("src/app/(protected)/layout.tsx")).toContain("IssmFeedbackProvider");
    expect(read("src/app/(vendor)/vendor/layout.tsx")).toContain("IssmFeedbackProvider");
  });

  it("ConfirmSubmitButton confirms before requestSubmit", () => {
    const source = read("src/components/feedback/confirm-submit-button.tsx");
    expect(source).toContain("useIssmConfirm");
    expect(source).toContain("requestSubmit");
    // type="submit" so requestSubmit(submitter) honors button formAction after confirm.
    expect(source).toContain('type="submit"');
    expect(source).toContain("event.preventDefault()");
    expect(source).toContain('issmConfirmBypass');
  });

  it("wires confirm on faculty/student self-profile and people save", () => {
    expect(read("src/components/people/faculty-self-profile-form.tsx")).toContain(
      "ConfirmSubmitButton",
    );
    expect(read("src/components/people/student-self-profile-form.tsx")).toContain(
      "ConfirmSubmitButton",
    );
    expect(read("src/components/people/people-workspace.tsx")).toContain("ConfirmSubmitButton");
    expect(read("src/components/layout/sign-out-button.tsx")).toContain("useIssmConfirm");
    expect(read("src/components/layout/sign-out-button.tsx")).not.toContain("window.confirm");
  });

  it("replaces browser confirms inventoried in mutation workspaces", () => {
    const files = [
      "src/components/timetable/manager-workspace.tsx",
      "src/components/placement/placement-student-data-workspace.tsx",
      "src/components/placement/offers-joining-simplified-workspace.tsx",
      "src/components/admissions/setup-workspace.tsx",
      "src/components/admissions/met-test-editor.tsx",
      "src/components/admissions/leads-workspace.tsx",
      "src/components/admissions/application-documents-panel.tsx",
      "src/components/academic-marks/marks-workspace-view.tsx",
      "src/components/academic-assessments/assessment-question-sources.tsx",
      "src/components/academic-assessments/academic-question-builder.tsx",
    ];
    for (const file of files) {
      const source = read(file);
      expect(source, file).not.toContain("window.confirm");
      if (file.endsWith("leads-workspace.tsx")) {
        // Lead Delete uses a dedicated mandatory-reason dialog instead of the generic confirm hook.
        expect(source, file).toContain("LeadDeleteDialog");
        continue;
      }
      expect(source, file).toContain("useIssmConfirm");
    }
  });
});
