import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_MARKS_WORKFLOW_TRANSITIONS,
  MARKS_REQUIRED_ASSESSMENT_STATUS,
  canTransitionMarksWorkflow,
  marksCorrectionRequestAllowed,
  marksPublishAllowed,
} from "@/lib/academic/marks-lifecycle";
import { ACADEMIC_MARKS_RPC } from "@/lib/academic/marks-service-contract";
import {
  academicMarkDraftEntrySchema,
  marksObtainedCompatibleWithStatus,
  marksWithinMaximum,
  requestAcademicAssessmentMarksCorrectionSchema,
  reviewAcademicAssessmentMarksCorrectionSchema,
  saveAcademicAssessmentMarksDraftSchema,
  toMarksDraftRpcEntries,
} from "@/lib/validation/academic-marks";
import {
  ACADEMIC_MARKS_AUDIT_ACTIONS,
  ACADEMIC_MARKS_CORRECTION_STATUSES,
  ACADEMIC_MARKS_WORKFLOW_STATUSES,
  ACADEMIC_MARK_ENTRY_STATUSES,
  ACADEMIC_MARK_SUBMITTED_ENTRY_STATUSES,
} from "@/types/academic-marks";
import { ACADEMIC_ASSESSMENT_STATUSES } from "@/types/academic-assessments";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION_PATH = "supabase/migrations/20260930120000_academics_assessment_marks.sql";
const ASSESSMENT_MIGRATION_PATH =
  "supabase/migrations/20260930105527_academics_assessments_foundation.sql";
const migration = read(MIGRATION_PATH);
const assessmentMigration = read(ASSESSMENT_MIGRATION_PATH);
const facultyAssignmentMigration = read(
  "supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql",
);

function sliceFn(name: string) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  expect(start).toBeGreaterThan(-1);
  const next = migration.indexOf("create or replace function public.", start + 1);
  const end = next === -1 ? migration.length : next;
  return migration.slice(start, end);
}

describe("Academics Marks Phase 1 foundation migration", () => {
  it("adds Marks workflow metadata without changing Assessment lifecycle statuses", () => {
    expect(migration).toContain("add column if not exists marks_status text");
    expect(migration).toContain("marks_started_at");
    expect(migration).toContain("marks_submitted_at");
    expect(migration).toContain("marks_submitted_by");
    expect(migration).toContain("marks_locked_at");
    expect(migration).toContain("marks_locked_by");
    expect(migration).toContain("results_published_at");
    expect(migration).toContain("results_published_by");
    expect(migration).toContain("marks_status in ('DRAFT', 'SUBMITTED', 'LOCKED')");
    for (const status of ACADEMIC_ASSESSMENT_STATUSES) {
      expect(assessmentMigration).toContain(`'${status}'`);
    }
    expect(migration).not.toMatch(/status in \('DRAFT', 'SCHEDULED', 'COMPLETED', 'CANCELLED', 'LOCKED'\)/);
    expect(migration).not.toMatch(/\bpass_mark\b|\bpass_percentage\b/);
    expect(migration).not.toMatch(/add column.*weightage|create table.*weightage/i);
    expect(migration).toContain("Does NOT create Marks UI, pass/fail, weightage, GPA/CGPA.");
  });

  it("creates academic_assessment_marks with required columns and unique student constraint", () => {
    expect(migration).toContain("create table public.academic_assessment_marks");
    for (const column of [
      "institution_id",
      "assessment_id",
      "student_profile_id",
      "entry_status",
      "marks_obtained",
      "remarks",
      "created_by",
      "updated_by",
      "created_at",
      "updated_at",
    ]) {
      expect(migration).toContain(column);
    }
    expect(migration).toContain("academic_assessment_marks_assessment_student_uidx");
    expect(migration).toContain("(assessment_id, student_profile_id)");
    const tableStart = migration.indexOf("create table public.academic_assessment_marks");
    const tableEnd = migration.indexOf(";", tableStart);
    const tableSql = migration.slice(tableStart, tableEnd);
    expect(tableSql).not.toContain("programme_id");
    expect(tableSql).not.toContain("maximum_marks");
    expect(tableSql).not.toContain("batch_id");
    expect(tableSql).not.toContain("subject_id");
  });

  it("locks entry statuses and PRESENT/ABSENT/WITHHELD/NOT_EVALUATED value rules", () => {
    for (const status of ACADEMIC_MARK_ENTRY_STATUSES) {
      expect(migration).toContain(`'${status}'`);
    }
    expect(migration).toContain("entry_status = 'PRESENT'");
    expect(migration).toContain("marks_obtained is not null");
    expect(migration).toContain("entry_status in ('ABSENT', 'WITHHELD', 'NOT_EVALUATED')");
    expect(migration).toContain("marks_obtained is null");
    expect(migration).not.toContain("'OD'");
  });

  it("enforces maximum marks via trigger against assessment.maximum_marks", () => {
    expect(migration).toContain("academic_assessment_marks_enforce_maximum");
    expect(sliceFn("academic_assessment_marks_enforce_maximum")).toContain("maximum_marks");
    expect(sliceFn("academic_assessment_marks_enforce_maximum")).toContain(
      "new.marks_obtained > v_max",
    );
    expect(sliceFn("academic_assessment_marks_enforce_maximum")).toContain(
      "round(new.marks_obtained, 2)",
    );
  });

  it("materializes ACTIVE roster on first draft and rejects empty roster / injection", () => {
    const materialize = sliceFn("academic_marks_materialize_roster");
    expect(materialize).toContain("sp.status = 'ACTIVE'");
    expect(materialize).toContain("e.status = 'ACTIVE'");
    expect(materialize).toContain("e.programme_id = p_assessment.programme_id");
    expect(materialize).toContain("e.batch_id = p_assessment.batch_id");
    expect(materialize).toContain("e.semester_id = p_assessment.semester_id");
    expect(materialize).toContain("e.section_id = p_assessment.section_id");
    expect(materialize).toContain("'NOT_EVALUATED'");
    expect(materialize).toContain("MARKS_EMPTY_ROSTER");

    const save = sliceFn("save_academic_assessment_marks_draft");
    expect(save).toContain("academic_marks_materialize_roster");
    expect(save).toContain("MARKS_STUDENT_NOT_IN_ROSTER");
    expect(save).toContain("marks_status is null");
    expect(save).toContain("academic_marks_lock_completed_assessment");
  });

  it("requires COMPLETED assessment for Marks workflow", () => {
    expect(sliceFn("academic_marks_lock_completed_assessment")).toContain(
      "v_row.status <> 'COMPLETED'",
    );
    expect(sliceFn("academic_marks_lock_completed_assessment")).toContain(
      "MARKS_ASSESSMENT_NOT_COMPLETED",
    );
    expect(MARKS_REQUIRED_ASSESSMENT_STATUS).toBe("COMPLETED");
  });

  it("creates controlled RPCs with SECURITY DEFINER and search_path", () => {
    for (const name of [
      "save_academic_assessment_marks_draft",
      "submit_academic_assessment_marks",
      "lock_academic_assessment_marks",
      "publish_academic_assessment_results",
      "request_academic_assessment_marks_correction",
      "review_academic_assessment_marks_correction",
    ]) {
      const body = sliceFn(name);
      expect(body).toContain("security definer");
      expect(body).toContain("set search_path = public");
      expect(migration).toContain(`grant execute on function public.${name}`);
      expect(migration).toContain(`revoke all on function public.${name}`);
    }
    expect(ACADEMIC_MARKS_RPC.saveDraft).toBe("save_academic_assessment_marks_draft");
    expect(ACADEMIC_MARKS_RPC.publish).toBe("publish_academic_assessment_results");
  });

  it("enforces submit/lock/publish/correction workflow rules", () => {
    const submit = sliceFn("submit_academic_assessment_marks");
    expect(submit).toContain("marks_status is distinct from 'DRAFT'");
    expect(submit).toContain("MARKS_NOT_FULLY_EVALUATED");
    expect(submit).toContain("'PRESENT', 'ABSENT', 'WITHHELD'");
    expect(submit).toContain("MARKS_SUBMIT");

    const lock = sliceFn("lock_academic_assessment_marks");
    expect(lock).toContain("academic_marks_require_lock_or_review_auth");
    expect(lock).toContain("marks_status is distinct from 'SUBMITTED'");
    expect(lock).toContain("MARKS_LOCK");
    expect(sliceFn("academic_marks_require_lock_or_review_auth")).toContain(
      "academic_assessment_require_mutate_auth",
    );
    expect(sliceFn("academic_marks_require_lock_or_review_auth")).toContain("false");
    expect(sliceFn("academic_marks_require_edit_auth")).toContain("true");

    const publish = sliceFn("publish_academic_assessment_results");
    expect(publish).toContain("academic_marks_require_publish_auth");
    expect(sliceFn("academic_marks_require_publish_auth")).toContain("is_academic_admin()");
    expect(publish).toContain("marks_status is distinct from 'LOCKED'");
    expect(publish).toContain("MARKS_PUBLISH");
    expect(publish).toContain("results_published_at is not null");

    const request = sliceFn("request_academic_assessment_marks_correction");
    expect(request).toContain("marks_status is distinct from 'LOCKED'");
    expect(request).toContain("MARKS_CORRECTION_PENDING");
    expect(request).toContain("MARKS_CORRECTION_REQUEST");

    const review = sliceFn("review_academic_assessment_marks_correction");
    expect(review).toContain("'APPROVE', 'REJECT'");
    expect(review).toContain("requested_by = v_actor and not public.is_academic_admin()");
    expect(review).toContain("results_published_at = null");
    expect(review).toContain("marks_status = 'DRAFT'");
    expect(review).toContain("MARKS_CORRECTION_APPROVE");
    expect(review).toContain("MARKS_CORRECTION_REJECT");
  });

  it("creates correction request table with pending uniqueness", () => {
    expect(migration).toContain("create table public.academic_assessment_mark_correction_requests");
    for (const status of ACADEMIC_MARKS_CORRECTION_STATUSES) {
      expect(migration).toContain(`'${status}'`);
    }
    expect(migration).toContain("academic_assessment_mark_correction_pending_uidx");
    expect(migration).toContain("where status = 'PENDING'");
  });

  it("enables forced RLS, SELECT-only grants, and role policies", () => {
    for (const table of [
      "academic_assessment_marks",
      "academic_assessment_mark_correction_requests",
    ]) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
      expect(migration).toContain(`alter table public.${table} force row level security`);
      expect(migration).toContain(
        `revoke all on table public.${table} from public, anon, authenticated`,
      );
      expect(migration).toContain(`grant select on table public.${table} to authenticated`);
      expect(migration).not.toMatch(
        new RegExp(`grant (insert|update|delete).*on table public\\.${table}`, "i"),
      );
    }

    expect(migration).toContain("academic_assessment_marks_select_admin");
    expect(migration).toContain("academic_assessment_marks_select_coordinator");
    expect(migration).toContain("academic_assessment_marks_select_faculty");
    expect(migration).toContain("academic_assessment_marks_select_student_published");
    expect(migration).toContain("results_published_at is not null");
    expect(migration).toContain("student_profile_id = public.current_student_profile_id()");
    expect(migration).toContain("coordinator_has_scope");
    expect(migration).toContain("faculty_has_subject_assignment_for_date");
  });

  it("reuses Assessment Faculty helper and does not redefine faculty_has_assignment", () => {
    expect(migration).toContain("faculty_has_subject_assignment_for_date");
    expect(migration).not.toMatch(/create or replace function public\.faculty_has_assignment\b/);
    expect(facultyAssignmentMigration).toContain(
      "create or replace function public.faculty_has_assignment",
    );
  });

  it("writes transactional Marks audits with approved actions", () => {
    expect(migration).toContain("academic_marks_write_required_audit");
    expect(migration).toContain("entity_type");
    expect(migration).toContain("'ACADEMIC_ASSESSMENT_MARK'");
    for (const action of ACADEMIC_MARKS_AUDIT_ACTIONS) {
      expect(migration).toContain(`'${action}'`);
    }
  });

  it("uses FOR UPDATE locking on assessment and correction transitions", () => {
    expect(sliceFn("academic_marks_lock_completed_assessment")).toContain("for update");
    expect(sliceFn("review_academic_assessment_marks_correction")).toContain("for update");
  });

  it("uses set_updated_at triggers", () => {
    expect(migration).toContain("academic_assessment_marks_set_updated_at");
    expect(migration).toContain("academic_assessment_mark_correction_set_updated_at");
    expect(migration).toContain("execute function public.set_updated_at()");
  });
});

describe("Academics Marks Phase 1 domain contracts", () => {
  it("encodes approved workflow transitions only", () => {
    for (const status of ACADEMIC_MARKS_WORKFLOW_STATUSES) {
      expect(status).toMatch(/^(DRAFT|SUBMITTED|LOCKED)$/);
    }
    expect(canTransitionMarksWorkflow(null, "DRAFT", "SAVE_DRAFT")).toBe(true);
    expect(canTransitionMarksWorkflow("DRAFT", "SUBMITTED", "SUBMIT")).toBe(true);
    expect(canTransitionMarksWorkflow("SUBMITTED", "LOCKED", "LOCK")).toBe(true);
    expect(canTransitionMarksWorkflow("LOCKED", "DRAFT", "CORRECTION_APPROVE")).toBe(true);
    expect(canTransitionMarksWorkflow("SUBMITTED", "DRAFT", "SAVE_DRAFT")).toBe(false);
    expect(canTransitionMarksWorkflow("LOCKED", "SUBMITTED", "SUBMIT")).toBe(false);
    expect(ALLOWED_MARKS_WORKFLOW_TRANSITIONS).toHaveLength(5);
    expect(marksPublishAllowed("LOCKED")).toBe(true);
    expect(marksPublishAllowed("SUBMITTED")).toBe(false);
    expect(marksCorrectionRequestAllowed("LOCKED")).toBe(true);
    expect(marksCorrectionRequestAllowed("DRAFT")).toBe(false);
  });

  it("validates mark entry status/value combinations", () => {
    expect(marksObtainedCompatibleWithStatus("PRESENT", 10)).toBe(true);
    expect(marksObtainedCompatibleWithStatus("PRESENT", null)).toBe(false);
    expect(marksObtainedCompatibleWithStatus("ABSENT", null)).toBe(true);
    expect(marksObtainedCompatibleWithStatus("ABSENT", 1)).toBe(false);
    expect(marksObtainedCompatibleWithStatus("WITHHELD", 1)).toBe(false);
    expect(marksObtainedCompatibleWithStatus("NOT_EVALUATED", 1)).toBe(false);
    expect(marksWithinMaximum(0, 50)).toBe(true);
    expect(marksWithinMaximum(50, 50)).toBe(true);
    expect(marksWithinMaximum(50.01, 50)).toBe(false);
    expect(marksWithinMaximum(-1, 50)).toBe(false);

    expect(
      academicMarkDraftEntrySchema.safeParse({
        studentProfileId: "00000000-0000-4000-8000-000000000001",
        entryStatus: "PRESENT",
        marksObtained: 12.5,
        remarks: null,
      }).success,
    ).toBe(true);

    expect(
      academicMarkDraftEntrySchema.safeParse({
        studentProfileId: "00000000-0000-4000-8000-000000000001",
        entryStatus: "PRESENT",
        marksObtained: null,
      }).success,
    ).toBe(false);

    expect(
      academicMarkDraftEntrySchema.safeParse({
        studentProfileId: "00000000-0000-4000-8000-000000000001",
        entryStatus: "ABSENT",
        marksObtained: 5,
      }).success,
    ).toBe(false);

    expect(
      academicMarkDraftEntrySchema.safeParse({
        studentProfileId: "00000000-0000-4000-8000-000000000001",
        entryStatus: "PRESENT",
        marksObtained: 1.234,
      }).success,
    ).toBe(false);

    const draft = saveAcademicAssessmentMarksDraftSchema.safeParse({
      assessmentId: "00000000-0000-4000-8000-000000000099",
      entries: [
        {
          studentProfileId: "00000000-0000-4000-8000-000000000001",
          entryStatus: "NOT_EVALUATED",
          marksObtained: null,
        },
      ],
    });
    expect(draft.success).toBe(true);
    if (draft.success) {
      expect(toMarksDraftRpcEntries(draft.data.entries)[0]).toMatchObject({
        student_profile_id: "00000000-0000-4000-8000-000000000001",
        entry_status: "NOT_EVALUATED",
        marks_obtained: null,
      });
    }

    expect(ACADEMIC_MARK_SUBMITTED_ENTRY_STATUSES).not.toContain("NOT_EVALUATED");

    expect(
      requestAcademicAssessmentMarksCorrectionSchema.safeParse({
        assessmentId: "00000000-0000-4000-8000-000000000099",
        reason: "ab",
      }).success,
    ).toBe(false);

    expect(
      reviewAcademicAssessmentMarksCorrectionSchema.safeParse({
        requestId: "00000000-0000-4000-8000-000000000088",
        decision: "APPROVE",
        reviewNote: null,
      }).success,
    ).toBe(true);
  });
});
