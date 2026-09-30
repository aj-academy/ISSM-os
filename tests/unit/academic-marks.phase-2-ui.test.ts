import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canLockMarks,
  canPublishMarks,
  canRequestMarksCorrection,
  canReviewMarksCorrection,
  canSaveMarksDraft,
  canSubmitMarks,
  marksFieldEnabled,
  marksListDisplayStatus,
} from "@/lib/academic/marks-ui";
import { ACADEMIC_MARKS_RPC } from "@/lib/academic/marks-service-contract";
import { mapAcademicMarksDbError } from "@/lib/academic/marks-db-errors";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { coordinatorNavLinks, facultyNavLinks, studentNavLinks } from "@/components/layout/app-nav-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics Marks Phase 2 UI", () => {
  it("adds Marks nav for Admin, Coordinator, and Faculty only", () => {
    expect(academicsAdminNavLinks.find((l) => l.key === "marks")?.href).toBe("/academics/admin/marks");
    expect(coordinatorNavLinks.find((l) => l.key === "marks")?.href).toBe(
      "/academics/coordinator/marks",
    );
    expect(facultyNavLinks.find((l) => l.key === "marks")?.href).toBe("/academics/faculty/marks");
    expect(studentNavLinks.find((l) => l.key === "marks")).toBeUndefined();
    // Student Results may exist (Phase 3); Marks Entry must not.
    expect(studentNavLinks.some((l) => /\/marks(?:\/|$)/i.test(l.href))).toBe(false);
  });

  it("creates Admin, Coordinator, and Faculty Marks routes without Student Marks Entry", () => {
    for (const file of [
      "src/app/(protected)/academics/admin/marks/page.tsx",
      "src/app/(protected)/academics/admin/marks/[assessmentId]/page.tsx",
      "src/app/(protected)/coordinator/marks/page.tsx",
      "src/app/(protected)/coordinator/marks/[assessmentId]/page.tsx",
      "src/app/(protected)/faculty/marks/page.tsx",
      "src/app/(protected)/faculty/marks/[assessmentId]/page.tsx",
    ]) {
      expect(read(file)).toContain("force-dynamic");
    }
    expect(read("src/app/(protected)/faculty/marks/[assessmentId]/page.tsx")).toContain("FACULTY");
    expect(() => read("src/app/(protected)/student/marks/page.tsx")).toThrow();
  });

  it("wires Marks mutations through server actions and RPCs only", () => {
    const actions = read("src/server/actions/academic-marks.ts");
    const service = read("src/server/services/academic-marks/service.ts");
    expect(actions).toContain('"use server"');
    expect(service).toContain(`rpc(ACADEMIC_MARKS_RPC.saveDraft`);
    expect(service).toContain(`rpc(ACADEMIC_MARKS_RPC.submit`);
    expect(service).toContain(`rpc(ACADEMIC_MARKS_RPC.lock`);
    expect(service).toContain(`rpc(ACADEMIC_MARKS_RPC.publish`);
    expect(service).toContain(`rpc(ACADEMIC_MARKS_RPC.requestCorrection`);
    expect(service).toContain(`rpc(ACADEMIC_MARKS_RPC.reviewCorrection`);
    expect(service).not.toMatch(/\.insert\(/);
    expect(service).not.toMatch(/\.update\(/);
    expect(service).not.toMatch(/\.delete\(/);
    expect(service).not.toMatch(/SERVICE_ROLE|createServiceRole|SUPABASE_SECRET/);
    expect(actions).not.toMatch(/SERVICE_ROLE|createServiceRole|SUPABASE_SECRET/);
    expect(ACADEMIC_MARKS_RPC.saveDraft).toBe("save_academic_assessment_marks_draft");
  });

  it("encodes role-gated workflow actions", () => {
    expect(marksListDisplayStatus(null)).toBe("NOT_STARTED");
    expect(canSaveMarksDraft(null)).toBe(true);
    expect(canSaveMarksDraft("DRAFT")).toBe(true);
    expect(canSaveMarksDraft("SUBMITTED")).toBe(false);
    expect(canSubmitMarks("DRAFT")).toBe(true);
    expect(canLockMarks("FACULTY", "SUBMITTED")).toBe(false);
    expect(canLockMarks("FACULTY_COORDINATOR", "SUBMITTED")).toBe(true);
    expect(canLockMarks("ACADEMIC_ADMIN", "SUBMITTED")).toBe(true);
    expect(canPublishMarks("FACULTY", "LOCKED")).toBe(false);
    expect(canPublishMarks("FACULTY_COORDINATOR", "LOCKED")).toBe(false);
    expect(canPublishMarks("ACADEMIC_ADMIN", "LOCKED")).toBe(true);
    expect(canRequestMarksCorrection("LOCKED", false)).toBe(true);
    expect(canRequestMarksCorrection("LOCKED", true)).toBe(false);
    expect(canReviewMarksCorrection("FACULTY", true)).toBe(false);
    expect(canReviewMarksCorrection("ACADEMIC_ADMIN", true)).toBe(true);
    expect(marksFieldEnabled("PRESENT")).toBe(true);
    expect(marksFieldEnabled("ABSENT")).toBe(false);
  });

  it("normalizes Marks DB errors without leaking SQL", () => {
    const forbidden = mapAcademicMarksDbError({ message: "MARKS_FORBIDDEN" });
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) {
      expect(forbidden.message.toLowerCase()).not.toContain("select ");
      expect(forbidden.code).toBe("MARKS_FORBIDDEN");
    }
    const uneval = mapAcademicMarksDbError({ message: "MARKS_NOT_FULLY_EVALUATED" });
    expect(uneval.ok).toBe(false);
    if (!uneval.ok) {
      expect(uneval.code).toBe("MARKS_NOT_FULLY_EVALUATED");
    }
  });

  it("does not add a Marks migration in Phase 2", () => {
    const files = readdirSync(path.resolve(process.cwd(), "supabase/migrations")).filter((name) =>
      name.endsWith(".sql"),
    );
    const versions = files.map((name) => name.slice(0, 14));
    expect(versions).toContain("20260930120000");
    const laterMarksMigrations = files.filter(
      (name) =>
        name.slice(0, 14) > "20260930120000" &&
        /assessment_marks|academic.?marks|marks_/i.test(name),
    );
    expect(laterMarksMigrations).toEqual([]);
  });
});
