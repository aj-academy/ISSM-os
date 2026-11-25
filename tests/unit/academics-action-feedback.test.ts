import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { academicFeedbackMessage } from "@/components/academic/academic-toast";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("academics action feedback", () => {
  it("provides a shared AcademicToastProvider with accessible live regions", () => {
    const toast = read("src/components/academic/academic-toast.tsx");
    expect(toast).toContain("AcademicToastProvider");
    expect(toast).toContain("useAcademicToast");
    expect(toast).toContain('aria-live="polite"');
    expect(toast).toContain('aria-live={item.tone === "error" ? "assertive" : "polite"}');
    expect(toast).toContain("Dismiss notification");
    const protectedLayout = read("src/app/(protected)/layout.tsx");
    expect(protectedLayout).toContain("IssmFeedbackProvider");
    const toastAlias = read("src/components/feedback/issm-toast.tsx");
    expect(toastAlias).toContain("AcademicToastProvider as IssmToastProvider");
  });

  it("closes syllabus modal only after confirmed save success", () => {
    const modal = read("src/components/academic/subject-syllabus-modal.tsx");
    expect(modal).toContain("saveSubjectSyllabusAction");
    expect(modal).toContain("toast.success");
    expect(modal).toContain("toast.error");
    expect(modal).toContain("if (onSaved) onSaved()");
    expect(modal).toContain("else onClose()");
    expect(modal).toMatch(/if \(!result\.ok\)[\s\S]*toast\.error[\s\S]*return/);
    expect(modal).toMatch(/toast\.success[\s\S]*if \(onSaved\) onSaved\(\)/);
    const action = read("src/server/actions/subject-syllabus.ts");
    expect(action).toContain("Syllabus saved successfully.");
    expect(action).toContain("Syllabus updated successfully.");
    expect(action).toContain("Unable to save syllabus. Please try again.");
  });

  it("wires setup / subject / timetable / attendance success feedback", () => {
    const workspace = read("src/components/academic/academic-workspace.tsx");
    expect(workspace).toContain("Subject created successfully.");
    expect(workspace).toContain("Academic programme created successfully.");
    expect(workspace).toContain("toast.success");
    const wizard = read("src/components/academic/subject-create-wizard.tsx");
    expect(wizard).toContain("Subject and syllabus created successfully.");
    expect(wizard).toContain("Subject created successfully.");
    const ttForm = read("src/components/timetable/timetable-form.tsx");
    expect(ttForm).toContain("Class scheduled successfully.");
    expect(ttForm).toContain("Class updated successfully.");
    expect(ttForm).toContain("Faculty already has another class during this period.");
    const ttActions = read("src/components/timetable/timetable-actions.tsx");
    expect(ttActions).toContain("Class rescheduled successfully.");
    expect(ttActions).toContain("Class cancelled successfully.");
    const attendance = read("src/components/attendance/faculty-attendance-marking-workspace.tsx");
    expect(attendance).toContain("Attendance draft saved.");
    expect(attendance).toContain("Attendance submitted successfully.");
    expect(attendance).toContain("Attendance has already been recorded for this class.");
  });

  it("normalizes unsafe technical errors for clients", () => {
    expect(academicFeedbackMessage("new row violates row-level security policy", "Unable to save.")).toBe(
      "Unable to save.",
    );
    expect(academicFeedbackMessage("permission denied for table subjects", "Unable to save.")).toBe(
      "You do not have permission to perform this action.",
    );
    expect(academicFeedbackMessage("duplicate key value violates unique constraint", "Unable to save.")).toBe(
      "This record already exists.",
    );
    expect(academicFeedbackMessage("Syllabus saved successfully.", "fallback")).toBe(
      "Syllabus saved successfully.",
    );
  });
});
