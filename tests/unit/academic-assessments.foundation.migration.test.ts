import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACADEMIC_ASSESSMENT_ACTION_RULES,
  ACADEMIC_ASSESSMENT_AUDIT_ACTION,
  ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS,
} from "@/lib/academic/assessment-lifecycle";
import { ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT } from "@/lib/validation/academic-assessments";
import {
  ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS,
  ACADEMIC_ASSESSMENT_STATUSES,
  ACADEMIC_ASSESSMENT_TYPES,
  STUDENT_VISIBLE_ACADEMIC_ASSESSMENT_STATUSES,
} from "@/types/academic-assessments";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION_PATH =
  "supabase/migrations/20260930105527_academics_assessments_foundation.sql";
const migration = read(MIGRATION_PATH);
const facultyAssignmentMigration = read(
  "supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql",
);
const lifecycle = read("src/lib/academic/assessment-lifecycle.ts");
const types = read("src/types/academic-assessments.ts");

function sliceFn(name: string) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  expect(start).toBeGreaterThan(-1);
  const next = migration.indexOf("create or replace function public.", start + 1);
  const end = next === -1 ? migration.length : next;
  return migration.slice(start, end);
}

describe("Academics Assessments Phase A DB foundation migration", () => {
  it("creates academic_assessments with required columns", () => {
    expect(migration).toContain("create table public.academic_assessments");
    for (const column of [
      "id uuid primary key",
      "institution_id",
      "programme_id",
      "batch_id",
      "semester_id",
      "section_id",
      "subject_id",
      "title text not null",
      "assessment_type text not null",
      "status text not null default 'DRAFT'",
      "starts_at timestamptz not null",
      "ends_at timestamptz",
      "maximum_marks numeric(8, 2) not null",
      "instructions text",
      "cancellation_reason text",
      "student_visible_at timestamptz",
      "created_by",
      "updated_by",
      "created_at timestamptz not null default now()",
      "updated_at timestamptz not null default now()",
    ]) {
      expect(migration).toContain(column);
    }
    expect(migration).not.toMatch(
      /\bobtained_marks\b|\bresult_status\b|create table public\.academic_assessment_marks/i,
    );
  });

  it("locks assessment types to the approved fixed list", () => {
    for (const type of ACADEMIC_ASSESSMENT_TYPES) {
      expect(migration).toContain(`'${type}'`);
    }
    expect(migration).toContain("academic_assessments_type_check");
    expect(migration).not.toContain("create table public.academic_assessment_types");
  });

  it("locks statuses to DRAFT SCHEDULED COMPLETED CANCELLED only", () => {
    expect(migration).toContain("status in ('DRAFT', 'SCHEDULED', 'COMPLETED', 'CANCELLED')");
    for (const banned of [
      "PUBLISHED",
      "IN_PROGRESS",
      "OVERDUE",
      "COMPLETION_PENDING",
      "ARCHIVED",
      "RESULTS_DRAFT",
      "RESULTS_PUBLISHED",
    ]) {
      expect(migration).not.toContain(`'${banned}'`);
    }
  });

  it("enforces maximum_marks > 0, <= 1000, and 2-decimal scale", () => {
    expect(migration).toContain("maximum_marks > 0");
    expect(migration).toContain(`maximum_marks <= ${ACADEMIC_ASSESSMENT_MAX_MARKS_LIMIT}`);
    expect(migration).toContain("maximum_marks = round(maximum_marks, 2)");
  });

  it("enforces schedule and cancellation-reason rules", () => {
    expect(migration).toContain("ends_at is null or ends_at >= starts_at");
    expect(migration).toContain("academic_assessments_cancellation_reason_check");
    expect(migration).toContain("status = 'CANCELLED'");
    expect(migration).toContain("char_length(btrim(cancellation_reason)) > 0");
    expect(migration).toContain("status <> 'CANCELLED'");
    expect(migration).toContain("and cancellation_reason is null");
  });

  it("documents and constrains student_visible_at semantics", () => {
    expect(migration).toContain("student_visible_at timestamptz");
    expect(migration).toContain("Stamped once on first DRAFT -> SCHEDULED");
    expect(migration).toContain("Never cleared");
    expect(migration).toContain("status <> 'DRAFT' or student_visible_at is null");
    expect(migration).toContain("status not in ('SCHEDULED', 'COMPLETED')");
    expect(migration).toContain("student_visible_at = coalesce(student_visible_at, now())");
    expect(migration).toContain("ASSESSMENT_STUDENT_VISIBLE_AT_IMMUTABLE");
  });

  it("enforces academic scope FKs and hierarchy/subject protection", () => {
    expect(migration).toContain("references public.institutions (id)");
    expect(migration).toContain("references public.programmes (id)");
    expect(migration).toContain("references public.batches (id)");
    expect(migration).toContain("references public.semesters (id)");
    expect(migration).toContain("references public.sections (id)");
    expect(migration).toContain("references public.subjects (id)");
    expect(migration).toContain("assert_academic_assessment_hierarchy");
    expect(migration).toContain("ASSESSMENT_SUBJECT_SEMESTER_MISMATCH");
    expect(migration).toContain("ASSESSMENT_SCOPE_IMMUTABLE");
    for (const field of ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS) {
      expect(migration).toContain(`new.${field} is distinct from old.${field}`);
    }
  });

  it("adds partial unique duplicate protection for non-CANCELLED rows", () => {
    expect(migration).toContain("academic_assessments_active_duplicate_uidx");
    expect(migration).toContain("where status <> 'CANCELLED'");
    expect(migration).toContain("assessment_type,");
    expect(migration).toContain("starts_at");
  });

  it("uses set_updated_at trigger helper", () => {
    expect(migration).toContain("academic_assessments_set_updated_at");
    expect(migration).toContain("execute function public.set_updated_at()");
  });

  it("enables and forces RLS with least-privilege grants", () => {
    expect(migration).toContain("alter table public.academic_assessments enable row level security");
    expect(migration).toContain("alter table public.academic_assessments force row level security");
    expect(migration).toContain(
      "revoke all on table public.academic_assessments from public, anon, authenticated",
    );
    expect(migration).toContain("grant select on table public.academic_assessments to authenticated");
    expect(migration).not.toMatch(
      /grant\s+(select,\s*)?(insert|update|delete|truncate|trigger|references)/i,
    );
    expect(migration).not.toContain("grant delete on table public.academic_assessments");
  });

  it("defines Admin / Coordinator / Faculty / Student SELECT policies", () => {
    expect(migration).toContain("academic_assessments_select_admin");
    expect(migration).toContain("is_academic_admin()");
    expect(migration).toContain("academic_assessments_select_coordinator");
    expect(migration).toContain("coordinator_has_scope(programme_id, batch_id, semester_id, section_id)");
    expect(migration).toContain("academic_assessments_select_faculty");
    expect(migration).toContain("faculty_has_subject_assignment_for_date(");
    expect(migration).toContain("academic_assessments_select_student");
  });

  it("hides DRAFT and never-scheduled cancelled from students; preserves visible cancelled", () => {
    const studentPolicy = migration.slice(
      migration.indexOf("create policy academic_assessments_select_student"),
      migration.length,
    );
    expect(studentPolicy).toContain("student_visible_at is not null");
    expect(studentPolicy).toContain("status in ('SCHEDULED', 'COMPLETED', 'CANCELLED')");
    expect(studentPolicy).toContain("sp.status = 'ACTIVE'");
    expect(studentPolicy).toContain("e.status = 'ACTIVE'");
    expect(studentPolicy).not.toContain("'DRAFT'");
  });

  it("creates Assessment-specific Faculty helper with ACTIVE + date rules", () => {
    const helper = sliceFn("faculty_has_subject_assignment_for_date");
    expect(helper).toContain("set search_path = public");
    expect(helper).toContain("current_app_user_is_active()");
    expect(helper).toContain("fp.status = 'ACTIVE'");
    expect(helper).toContain("a.status = 'ACTIVE'");
    expect(helper).toContain("a.subject_id = p_subject_id");
    expect(helper).toContain("a.effective_from <= p_on_date");
    expect(helper).toContain("a.effective_to is null or a.effective_to >= p_on_date");
    expect(helper).toContain("a.institution_id = public.current_app_user_institution_id()");
  });

  it("does not modify existing faculty_has_assignment", () => {
    expect(migration).not.toContain("create or replace function public.faculty_has_assignment");
    expect(migration).not.toContain("drop function public.faculty_has_assignment");
    expect(facultyAssignmentMigration).toContain(
      "create or replace function public.faculty_has_assignment(",
    );
  });

  it("pins SECURITY DEFINER search_path and exposes write RPCs", () => {
    for (const name of [
      "create_academic_assessment",
      "update_academic_assessment_draft",
      "schedule_academic_assessment",
      "reschedule_academic_assessment",
      "complete_academic_assessment",
      "cancel_academic_assessment",
      "academic_assessment_write_required_audit",
      "faculty_has_subject_assignment_for_date",
    ]) {
      const fn = sliceFn(name);
      expect(fn).toContain("security definer");
      expect(fn).toContain("set search_path = public");
    }

    expect(migration).toContain("grant execute on function public.create_academic_assessment");
    expect(migration).toContain("grant execute on function public.update_academic_assessment_draft");
    expect(migration).toContain("grant execute on function public.schedule_academic_assessment");
    expect(migration).toContain("grant execute on function public.reschedule_academic_assessment");
    expect(migration).toContain("grant execute on function public.complete_academic_assessment");
    expect(migration).toContain("grant execute on function public.cancel_academic_assessment");
  });

  it("writes transactional audit actions matching the TypeScript contract", () => {
    for (const action of Object.values(ACADEMIC_ASSESSMENT_AUDIT_ACTION)) {
      expect(migration).toContain(`'${action}'`);
    }
    expect(migration).toContain("academic_assessment_write_required_audit(");
    expect(migration).toContain("insert into public.audit_logs");
    expect(migration).not.toContain("academic_assessment_events");
  });

  it("enforces lifecycle locks and faculty cancel ban", () => {
    expect(migration).toContain("for update");
    expect(migration).toContain("ASSESSMENT_INVALID_TRANSITION");
    expect(migration).toContain("ASSESSMENT_TERMINAL_STATUS");
    expect(sliceFn("schedule_academic_assessment")).toContain("v_before.status <> 'DRAFT'");
    expect(sliceFn("reschedule_academic_assessment")).toContain("v_before.status <> 'SCHEDULED'");
    expect(sliceFn("complete_academic_assessment")).toContain("v_before.status <> 'SCHEDULED'");
    expect(sliceFn("cancel_academic_assessment")).toContain(
      "v_before.status not in ('DRAFT', 'SCHEDULED')",
    );
    expect(sliceFn("cancel_academic_assessment")).toContain("Faculty and Students are not allowed");
    expect(sliceFn("reschedule_academic_assessment")).toContain(
      "NEW proposed Assessment date",
    );
  });

  it("matches TypeScript lifecycle transitions and roles", () => {
    expect(ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS.DRAFT).toEqual(["SCHEDULED", "CANCELLED"]);
    expect(ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS.SCHEDULED).toEqual([
      "SCHEDULED",
      "COMPLETED",
      "CANCELLED",
    ]);
    expect(ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS.COMPLETED).toEqual([]);
    expect(ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS.CANCELLED).toEqual([]);

    expect(ACADEMIC_ASSESSMENT_ACTION_RULES.CREATE.to).toBe("DRAFT");
    expect(ACADEMIC_ASSESSMENT_ACTION_RULES.UPDATE_DRAFT.from).toEqual(["DRAFT"]);
    expect(ACADEMIC_ASSESSMENT_ACTION_RULES.SCHEDULE.from).toEqual(["DRAFT"]);
    expect(ACADEMIC_ASSESSMENT_ACTION_RULES.RESCHEDULE.from).toEqual(["SCHEDULED"]);
    expect(ACADEMIC_ASSESSMENT_ACTION_RULES.COMPLETE.from).toEqual(["SCHEDULED"]);
    expect(ACADEMIC_ASSESSMENT_ACTION_RULES.CANCEL.from).toEqual(["DRAFT", "SCHEDULED"]);

    expect([...ACADEMIC_ASSESSMENT_STATUSES]).toEqual([
      "DRAFT",
      "SCHEDULED",
      "COMPLETED",
      "CANCELLED",
    ]);
    expect([...STUDENT_VISIBLE_ACADEMIC_ASSESSMENT_STATUSES]).toEqual([
      "SCHEDULED",
      "COMPLETED",
      "CANCELLED",
    ]);
    expect(lifecycle).toContain("nextStudentVisibleAt");
    expect(types).toContain("student_visible_at");
  });
});
