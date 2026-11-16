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
    expect(source).toContain('type="button"');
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
});
