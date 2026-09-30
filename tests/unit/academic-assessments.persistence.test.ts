import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { mapAcademicAssessmentDbError } from "@/lib/academic/assessment-db-errors";
import {
  ACADEMIC_ASSESSMENT_SELECT,
  mapAcademicAssessmentRow,
  toAssessmentDetail,
  toAssessmentListItem,
  toStudentAssessmentRecord,
  type AcademicAssessmentDbRow,
} from "@/lib/academic/assessment-row-map";
import { EMPTY_ASSESSMENT_FILTERS, summarizeAssessments } from "@/lib/academic/assessment-ui";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const sampleRow: AcademicAssessmentDbRow = {
  id: "20000000-0000-4000-8000-000000000001",
  institution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  programme_id: "11111111-1111-4111-8111-111111111111",
  batch_id: "22222222-2222-4222-8222-222222222222",
  semester_id: "33333333-3333-4333-8333-333333333333",
  section_id: "44444444-4444-4444-8444-444444444444",
  subject_id: "55555555-5555-4555-8555-555555555555",
  title: "Unit Test 1",
  assessment_type: "INTERNAL_TEST",
  status: "SCHEDULED",
  starts_at: "2026-10-05T04:00:00.000Z",
  ends_at: null,
  maximum_marks: "25.5",
  instructions: "Bring calculator",
  cancellation_reason: null,
  student_visible_at: "2026-10-01T10:00:00.000Z",
  created_by: null,
  updated_by: null,
  created_at: "2026-10-01T10:00:00.000Z",
  updated_at: "2026-10-01T10:00:00.000Z",
  programmes: { name: "Computer Applications", code: "BCA" },
  batches: { name: "2025" },
  semesters: { name: "Semester 1" },
  sections: { name: "A" },
  subjects: { name: "Programming", code: "CS101" },
};

describe("Assessment row mapping", () => {
  it("maps database rows into list and detail DTOs", () => {
    const item = toAssessmentListItem(sampleRow);
    expect(item).toMatchObject({
      id: sampleRow.id,
      title: "Unit Test 1",
      assessmentType: "INTERNAL_TEST",
      status: "SCHEDULED",
      subjectLabel: "CS101 — Programming",
      programmeLabel: "BCA — Computer Applications",
      maximumMarks: 25.5,
      studentVisibleAt: sampleRow.student_visible_at,
    });
    const detail = toAssessmentDetail(sampleRow);
    expect(detail?.programmeId).toBe(sampleRow.programme_id);
    expect(detail?.instructions).toBe("Bring calculator");
  });

  it("rejects unknown type/status and maps student records", () => {
    expect(toAssessmentListItem({ ...sampleRow, status: "PUBLISHED" })).toBeNull();
    expect(mapAcademicAssessmentRow({ ...sampleRow, assessment_type: "ESSAY" })).toBeNull();
    const student = toStudentAssessmentRecord(sampleRow);
    expect(student?.subjectLabel).toBe("CS101 — Programming");
    expect(student?.status).toBe("SCHEDULED");
  });

  it("summarizes an empty result set without inventing rows", () => {
    expect(summarizeAssessments([], "2026-10-05T00:00:00.000Z")).toEqual({
      total: 0,
      draft: 0,
      scheduled: 0,
      upcoming: 0,
      completionPending: 0,
      completed: 0,
      cancelled: 0,
    });
    expect(EMPTY_ASSESSMENT_FILTERS.page).toBe(1);
  });
});

describe("Assessment DB error mapping", () => {
  it("maps forbidden, not found, conflict, validation, and duplicate cases safely", () => {
    expect(mapAcademicAssessmentDbError({ message: "ASSESSMENT_FORBIDDEN" }).code).toBe("FORBIDDEN");
    expect(mapAcademicAssessmentDbError({ message: "ASSESSMENT_NOT_FOUND" }).code).toBe("NOT_FOUND");
    expect(mapAcademicAssessmentDbError({ message: "ASSESSMENT_INVALID_TRANSITION" }).code).toBe(
      "CONFLICT",
    );
    expect(mapAcademicAssessmentDbError({ message: "ASSESSMENT_VALIDATION" }).code).toBe(
      "VALIDATION_ERROR",
    );
    expect(mapAcademicAssessmentDbError({ code: "23505", message: "duplicate key" }).code).toBe(
      "CONFLICT",
    );
    expect(mapAcademicAssessmentDbError({ message: "ASSESSMENT_FORBIDDEN" }).message).not.toMatch(
      /stack|sql|function public/i,
    );
  });
});

describe("Assessment persistence wiring contracts", () => {
  it("uses authenticated client and exact RPC names from the foundation migration", () => {
    const service = read("src/server/services/academic-assessments/service.ts");
    const actions = read("src/server/actions/academic-assessments.ts");
    const handlers = read("src/server/actions/academic-assessment-handlers.ts");
    const migration = read(
      "supabase/migrations/20260930105527_academics_assessments_foundation.sql",
    );
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).not.toContain("SUPABASE_SECRET_KEY");
    expect(service).toContain('rpc("create_academic_assessment"');
    expect(service).toContain('rpc("update_academic_assessment_draft"');
    expect(service).toContain('rpc("schedule_academic_assessment"');
    expect(service).toContain('rpc("reschedule_academic_assessment"');
    expect(service).toContain('rpc("complete_academic_assessment"');
    expect(service).toContain('rpc("cancel_academic_assessment"');
    expect(service).not.toMatch(/\.insert\(\s*\{/);
    expect(service).not.toMatch(/\.update\(\s*\{/);
    expect(service).not.toMatch(/\.delete\(/);
    expect(service).toContain("isAcademicAssessmentPersistenceWired");
    expect(service).toMatch(/return true/);

    for (const name of [
      "create_academic_assessment",
      "update_academic_assessment_draft",
      "schedule_academic_assessment",
      "reschedule_academic_assessment",
      "complete_academic_assessment",
      "cancel_academic_assessment",
    ]) {
      expect(migration).toContain(`create or replace function public.${name}`);
    }

    expect(actions).toContain("revalidatePath");
    expect(actions).toContain("submitAcademicAssessmentFormAction");
    expect(handlers).toContain("facultyAssessmentActionHandlers");
    expect(handlers).toContain("academicAssessmentActionHandlers");
    expect(handlers).toMatch(/facultyAssessmentActionHandlers[\s\S]*complete:/);
    expect(handlers).not.toMatch(/facultyAssessmentActionHandlers[\s\S]*cancel:/);
    expect(ACADEMIC_ASSESSMENT_SELECT).toContain("student_visible_at");
  });

  it("wires Admin, Coordinator, and Faculty pages to real actions", () => {
    const adminNew = read("src/app/(protected)/academics/admin/assessments/new/page.tsx");
    const adminDetail = read("src/app/(protected)/academics/admin/assessments/[id]/page.tsx");
    const coordNew = read("src/app/(protected)/coordinator/assessments/new/page.tsx");
    const coordDetail = read("src/app/(protected)/coordinator/assessments/[id]/page.tsx");
    const facultyNew = read("src/app/(protected)/faculty/assessments/new/page.tsx");
    const facultyDetail = read("src/app/(protected)/faculty/assessments/[id]/page.tsx");

    expect(adminNew).toContain("submitAcademicAssessmentFormAction");
    expect(adminDetail).toContain("academicAssessmentActionHandlers");
    expect(coordNew).toContain("submitAcademicAssessmentFormAction");
    expect(coordDetail).toContain("academicAssessmentActionHandlers");
    expect(facultyNew).toContain("submitFacultyAssessmentFormAction");
    expect(facultyDetail).toContain("facultyAssessmentActionHandlers");
    expect(facultyDetail).not.toContain("academicAssessmentActionHandlers");
  });

  it("does not add a new Assessment migration in Phase G", () => {
    const files = readdirSync(path.resolve(process.cwd(), "supabase/migrations")).filter((f) =>
      f.endsWith(".sql"),
    );
    const assessmentMigrations = files.filter((f) => f.includes("academics_assessments"));
    expect(assessmentMigrations).toEqual([
      "20260930105527_academics_assessments_foundation.sql",
    ]);
  });
});
