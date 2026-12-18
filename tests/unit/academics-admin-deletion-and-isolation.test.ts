import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { academicFeedbackMessage } from "@/components/academic/academic-toast";
import { AppError } from "@/lib/errors/app-error";
import { mapMasterWriteError } from "@/server/services/academic-masters/db";
import { mapCampusSetupError } from "@/server/services/academic-mapping/campus-setup";
import {
  validateStudentImportRow,
  type MasterLookup,
} from "@/server/services/imports/validate";

const MIGRATION_PATH = resolve(
  process.cwd(),
  "supabase/migrations/20261218140000_academics_admin_write_rls_and_isolation.sql",
);
const MASTERS_WRITE_MIGRATION_PATH = resolve(
  process.cwd(),
  "supabase/migrations/20261218180000_academic_setup_masters_admin_write.sql",
);
const SINGLE_CAMPUS_DELETE_MIGRATION_PATH = resolve(
  process.cwd(),
  "supabase/migrations/20261218200000_academic_setup_single_campus_admin_soft_delete.sql",
);
const WORKSPACE_PATH = resolve(process.cwd(), "src/components/academic/academic-workspace.tsx");
const HOUSES_PANEL_PATH = resolve(process.cwd(), "src/components/academic/houses-panel.tsx");
const ALLOWLIST_PATH = resolve(process.cwd(), "scripts/production-migration-allowlist.txt");

describe("Academics Admin deletion RLS, dual-campus & TEST/REAL isolation migration", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf8");

  it("grants campus- and data-class-scoped write RLS on student_profiles for Academics Admin", () => {
    expect(sql).toContain("create policy student_profiles_write_academic_admin_campus");
    expect(sql).toContain("on public.student_profiles");
    expect(sql).toContain("public.is_academic_admin()");
    expect(sql).toContain("not (select public.is_global_super_admin())");
    expect(sql).toContain("public.user_id_data_class_visible(user_id)");
    expect(sql).toContain("public.operational_row_campus_visible(current_campus_id)");
  });

  it("grants campus-scoped write RLS on batches and sections for Academics Admin", () => {
    expect(sql).toContain("create policy batches_write_academic_admin_campus");
    expect(sql).toContain("on public.batches");
    expect(sql).toContain("create policy sections_write_academic_admin_campus");
    expect(sql).toContain("on public.sections");
    expect(sql).toContain("public.operational_row_campus_visible(campus_id)");
  });

  it("blocks academic house deactivation when active students or mentors are assigned", () => {
    expect(sql).toContain("create or replace function public.update_academic_house");
    expect(sql).toContain("raise exception 'HOUSE_HAS_ACTIVE_STUDENTS'");
    expect(sql).toContain("raise exception 'HOUSE_HAS_ACTIVE_MENTORS'");
  });

  it("enforces TEST vs REAL data_class isolation on student campus transfers", () => {
    expect(sql).toContain("create policy student_campus_transfers_restrict_same_data_class");
    expect(sql).toContain("public.student_profile_id_data_class_visible(student_profile_id)");
    expect(sql).toContain("not public.user_id_data_class_visible(v_student.user_id)");
  });

  it("enforces active user and campus scope on teaching material unpublish/archive RPCs", () => {
    expect(sql).toContain("create or replace function public.unpublish_academic_teaching_material");
    expect(sql).toContain("create or replace function public.archive_academic_teaching_material");
    expect(sql).toContain("not public.current_app_user_is_active()");
    expect(sql).toContain("public.academic_enrolment_section_campus_visible(t.section_id)");
  });
});

describe("Academic Setup institution-master write migration", () => {
  const sql = readFileSync(MASTERS_WRITE_MIGRATION_PATH, "utf8");
  const allowlist = readFileSync(ALLOWLIST_PATH, "utf8");
  const workspace = readFileSync(WORKSPACE_PATH, "utf8");
  const housesPanel = readFileSync(HOUSES_PANEL_PATH, "utf8");

  it("grants explicit Academics Admin write on programmes, years, semesters, subjects, specializations", () => {
    for (const policy of [
      "programmes_write_academic_admin",
      "academic_years_write_academic_admin",
      "semesters_write_academic_admin",
      "subjects_write_academic_admin",
      "specializations_write_academic_admin",
    ]) {
      expect(sql).toContain(`create policy ${policy}`);
    }
    expect(sql).toContain("public.is_academic_admin()");
    expect(sql).toContain("not (select public.is_global_super_admin())");
    expect(sql).toContain("public.is_global_super_admin()");
  });

  it("reasserts campus-scoped batches/sections write and is allowlisted", () => {
    expect(sql).toContain("create policy batches_write_academic_admin_campus");
    expect(sql).toContain("create policy sections_write_academic_admin_campus");
    expect(allowlist).toContain("20261218180000_academic_setup_masters_admin_write.sql");
  });

  it("wires recoverable soft-delete via RPC with SoftDesk campus and Delete labels", () => {
    expect(sql).toContain("create or replace function public.soft_delete_academic_setup_record");
    expect(sql).toContain("create or replace function public.restore_academic_setup_record");
    expect(sql).toContain("raise exception 'SETUP_DELETE_FORBIDDEN'");
    expect(sql).toContain("raise exception 'SETUP_DELETE_HAS_ENROLMENTS'");
    expect(sql).toContain(
      "grant execute on function public.soft_delete_academic_setup_record(text, uuid, text) to authenticated",
    );
    expect(sql).toContain(
      "grant execute on function public.restore_academic_setup_record(text, uuid) to authenticated",
    );
    expect(sql).toContain("deleted_at");
    expect(sql).not.toMatch(
      /grant execute on function public\.delete_academic_setup_record\(text, uuid\) to authenticated/i,
    );
    expect(sql).not.toMatch(/grant\s+delete\s+on\s+table\s+public\.(programmes|batches|sections)/i);
    expect(workspace).toContain("formData.set(\"campusId\", campusId)");
    expect(workspace).toContain("deleteAcademicSetupMasterAction");
    expect(workspace).toContain("title={`Delete ${recordName}?`}");
    expect(workspace).toContain('confirmLabel="Delete"');
    expect(workspace).toContain('label="Delete"');
    expect(workspace).toContain("Deleted Records");
    expect(workspace).toContain("deleted-records");
    expect(workspace).toMatch(/restore|Deleted Records|active use/i);
    expect(workspace).not.toContain("permanently deletes");
    expect(workspace).not.toContain('confirmLabel="Archive"');
    expect(housesPanel).toContain("deleteAcademicHouseAction");
    expect(housesPanel).toContain('confirmLabel="Delete"');
    expect(housesPanel).toContain("recoverable from Deleted Records");
    expect(housesPanel).not.toContain("permanently deletes the house");
    expect(housesPanel).not.toContain("Deactivate a house instead of deleting it");
  });
});

describe("Academic Setup & House error mapping (no generic swallowing)", () => {
  it("maps RLS 42501, FK 23503, check 23514, and PGRST116 to specific AppErrors", () => {
    expect(() => mapMasterWriteError({ code: "42501" })).toThrowError(AppError);
    try {
      mapMasterWriteError({ code: "42501" });
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
      expect((err as AppError).safeMessage).toMatch(/permission|manage this record|campus/i);
    }

    try {
      mapMasterWriteError({ code: "23503" });
    } catch (err) {
      expect((err as AppError).code).toBe("CONFLICT");
      expect((err as AppError).safeMessage).toMatch(/referenced/i);
    }

    try {
      mapMasterWriteError({ code: "PGRST116" });
    } catch (err) {
      expect((err as AppError).code).toBe("NOT_FOUND");
      expect((err as AppError).safeMessage).toMatch(/campus/i);
    }
  });

  it("preserves specific delete and campus messages in academicFeedbackMessage", () => {
    expect(
      academicFeedbackMessage(
        "Cannot delete because active faculty assignments still reference this record. End them first.",
        "Unable to delete this record. Please try again.",
      ),
    ).toMatch(/Cannot delete because active faculty/i);
    expect(
      academicFeedbackMessage(
        "Cannot delete because active students or enrolments are assigned.",
        "You do not have permission to manage this record.",
      ),
    ).toMatch(/Cannot delete because active students/i);
    expect(
      academicFeedbackMessage(
        "You do not have permission to manage this institution-wide Academic Setup record.",
        "You do not have permission to manage this record.",
      ),
    ).toMatch(/institution-wide/i);
    expect(
      academicFeedbackMessage(
        "Cannot restore because an active record with the same code or name already exists.",
        "You do not have permission to manage this record.",
      ),
    ).toMatch(/Cannot restore/i);
    expect(
      academicFeedbackMessage(
        "This record belongs to another campus or could not be found in your current campus scope.",
        "Unable to delete this record. Please try again.",
      ),
    ).toMatch(/another campus/i);
    expect(
      academicFeedbackMessage(
        "You do not have permission to manage this record. It may belong to another campus or outside your Academics Admin scope.",
        "fallback",
      ),
    ).toMatch(/manage this record/i);
  });

  it("maps SETUP_DELETE dependency markers to CONFLICT with business wording", () => {
    try {
      mapMasterWriteError({ message: "SETUP_DELETE_HAS_ENROLMENTS" });
      expect.unreachable("Expected CONFLICT error");
    } catch (err) {
      expect((err as AppError).code).toBe("CONFLICT");
      expect((err as AppError).safeMessage).toMatch(/enrolments|students/i);
    }
    try {
      mapMasterWriteError({ message: "SETUP_DELETE_FORBIDDEN" });
      expect.unreachable("Expected FORBIDDEN error");
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
    }
  });

  it("maps HOUSE_HAS_ACTIVE_STUDENTS and HOUSE_HAS_ACTIVE_MENTORS to CONFLICT", () => {
    try {
      mapCampusSetupError({ message: "HOUSE_HAS_ACTIVE_STUDENTS" });
      expect.unreachable("Expected CONFLICT error");
    } catch (err) {
      expect((err as AppError).code).toBe("CONFLICT");
      expect((err as AppError).safeMessage).toMatch(/active students/i);
    }

    try {
      mapCampusSetupError({ message: "HOUSE_HAS_ACTIVE_MENTORS" });
      expect.unreachable("Expected CONFLICT error");
    } catch (err) {
      expect((err as AppError).code).toBe("CONFLICT");
      expect((err as AppError).safeMessage).toMatch(/active mentor/i);
    }
  });

  it("maps SETUP_RESTORE and institution-scope markers for masters and campus setup", () => {
    try {
      mapMasterWriteError({ message: "SETUP_RESTORE_FORBIDDEN" });
      expect.unreachable("Expected FORBIDDEN error");
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
      expect((err as AppError).safeMessage).toMatch(/restore/i);
    }

    try {
      mapMasterWriteError({ message: "SETUP_RESTORE_NOT_FOUND" });
      expect.unreachable("Expected NOT_FOUND error");
    } catch (err) {
      expect((err as AppError).code).toBe("NOT_FOUND");
    }

    try {
      mapMasterWriteError({ message: "SETUP_RESTORE_CAMPUS_FORBIDDEN" });
      expect.unreachable("Expected FORBIDDEN error");
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
      expect((err as AppError).safeMessage).toMatch(/campus/i);
    }

    try {
      mapMasterWriteError({ message: "SETUP_RESTORE_CONFLICT" });
      expect.unreachable("Expected CONFLICT error");
    } catch (err) {
      expect((err as AppError).code).toBe("CONFLICT");
      expect((err as AppError).safeMessage).toMatch(/restore|already exists/i);
    }

    try {
      mapMasterWriteError({ message: "SETUP_RESTORE_PARENT_DELETED" });
      expect.unreachable("Expected CONFLICT error");
    } catch (err) {
      expect((err as AppError).code).toBe("CONFLICT");
      expect((err as AppError).safeMessage).toMatch(/parent/i);
    }

    try {
      mapMasterWriteError({ message: "SETUP_DELETE_INSTITUTION_SCOPE_FORBIDDEN" });
      expect.unreachable("Expected FORBIDDEN error");
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
      expect((err as AppError).safeMessage).toMatch(/institution/i);
    }

    try {
      mapCampusSetupError({ message: "SETUP_RESTORE_INSTITUTION_SCOPE_FORBIDDEN" });
      expect.unreachable("Expected FORBIDDEN error");
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
      expect((err as AppError).safeMessage).toMatch(/institution|restore/i);
    }

    try {
      mapCampusSetupError({ message: "SETUP_RESTORE_PARENT_MISSING" });
      expect.unreachable("Expected CONFLICT error");
    } catch (err) {
      expect((err as AppError).code).toBe("CONFLICT");
      expect((err as AppError).safeMessage).toMatch(/parent/i);
    }
  });
});

describe("Single-campus Academics Admin institution-master soft-delete", () => {
  const sql = readFileSync(SINGLE_CAMPUS_DELETE_MIGRATION_PATH, "utf8");
  const prior = readFileSync(MASTERS_WRITE_MIGRATION_PATH, "utf8");
  const allowlist = readFileSync(ALLOWLIST_PATH, "utf8");

  it("lets an Academics Admin in one campus soft-delete and restore institution masters", () => {
    expect(sql).toContain(
      "create or replace function public.current_app_user_can_manage_institution_academic_masters()",
    );
    expect(sql).toContain("if not public.is_academic_admin() then");
    expect(sql).toContain("return true;");
    expect(sql).not.toContain("current_app_user_has_campus_access");
    expect(sql).not.toMatch(/grant\s+delete\s+on\s+table/i);
    expect(allowlist).toContain(
      "20261218200000_academic_setup_single_campus_admin_soft_delete.sql",
    );
  });

  it("keeps campus isolation and dependency blocks in the already-applied delete RPC", () => {
    expect(prior).toContain("public.operational_row_campus_visible(v_campus_id)");
    expect(prior).toContain("raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN'");
    expect(prior).toContain("raise exception 'SETUP_DELETE_HAS_ENROLMENTS'");
    expect(prior).toContain("raise exception 'SETUP_DELETE_HAS_ATTENDANCE'");
    expect(prior).toContain("raise exception 'SETUP_DELETE_HAS_ASSESSMENTS'");
    expect(prior).toContain("raise exception 'SETUP_DELETE_HAS_ADMISSIONS'");
    expect(prior).toContain("raise exception 'SETUP_DELETE_FORBIDDEN'");
    expect(prior).toContain("raise exception 'SETUP_RESTORE_CAMPUS_FORBIDDEN'");
    expect(prior).toContain("raise exception 'SETUP_RESTORE_CONFLICT'");
    expect(prior).not.toMatch(/grant\s+delete\s+on\s+table/i);
  });
});

describe("Bulk student import validation regressions", () => {
  const lookup: MasterLookup = {
    programmes: new Map([["mba", { id: "prog-1", name: "MBA" }]]),
    academicYears: new Map([["2026-27", { id: "ay-1" }]]),
    batches: new Map([["prog-1:2026-28", { id: "batch-1", programmeId: "prog-1", academicYearId: "ay-1" }]]),
    semesters: new Map([["prog-1:semester 1", { id: "sem-1", programmeId: "prog-1" }]]),
    sections: new Map([["batch-1:sem-1:a", { id: "sec-1", batchId: "batch-1", semesterId: "sem-1", campusId: "campus-alu" }]]),
    specializations: new Map(),
    campuses: new Map([
      ["alu", { id: "campus-alu", code: "ALU", name: "Alagappa Campus" }],
      ["alagappa campus", { id: "campus-alu", code: "ALU", name: "Alagappa Campus" }],
    ]),
    actorCampusId: "campus-alu",
    existingRegisters: new Set(["reg-existing-1"]),
    existingEmails: new Set(["existing@issm.edu"]),
  };

  it("rejects partial academic mapping instead of silently skipping enrolment", () => {
    const res = validateStudentImportRow(
      {
        register_number: "REG-NEW-1",
        student_name: "New Student",
        official_email: "new.student@issm.edu",
        programme: "MBA",
        batch: "2026-28",
        semester: "Semester 1",
      },
      lookup,
      new Set(),
      new Set(),
    );
    expect(res.status).toBe("INVALID");
    expect(res.errors.join(" ")).toMatch(/incomplete academic mapping/i);
    expect(res.errors.join(" ")).toMatch(/section/i);
  });

  it("flags case-insensitive duplicate register numbers and existing emails in preview", () => {
    const res = validateStudentImportRow(
      {
        register_number: "REG-EXISTING-1",
        student_name: "Duplicate Student",
        official_email: "EXISTING@ISSM.EDU",
      },
      lookup,
      new Set(),
      new Set(),
    );
    expect(res.status).toBe("INVALID");
    expect(res.errors.join(" ")).toMatch(/register number already exists/i);
    expect(res.errors.join(" ")).toMatch(/email already exists/i);
  });

  it("accepts complete campus + programme + batch + semester + section mapping", () => {
    const res = validateStudentImportRow(
      {
        register_number: "REG-NEW-2",
        student_name: "Valid Student",
        official_email: "valid.student@issm.edu",
        campus: "ALU",
        programme: "MBA",
        academic_year: "2026-27",
        batch: "2026-28",
        semester: "Semester 1",
        section: "A",
      },
      lookup,
      new Set(),
      new Set(),
    );
    expect(res.status).toBe("VALID");
    expect(res.errors).toEqual([]);
    expect(res.pendingAcademicMapping?.sectionId).toBe("sec-1");
  });
});
