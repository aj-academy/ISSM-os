import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath =
  "supabase/migrations/20261010180000_academics_admission_handover_auth_bridge.sql";
const migration = readFileSync(path.resolve(process.cwd(), migrationPath), "utf8");

describe("academics admission handover auth bridge migration", () => {
  it("adds Academics read/activate RPCs without new tables or columns", () => {
    expect(migration).toContain("academics_list_admission_handovers");
    expect(migration).toContain("academics_get_admission_handover");
    expect(migration).toContain("academics_finalize_admission_student_handover");
    expect(migration).toContain("_finalize_admission_student_handover_core");
    expect(migration).not.toMatch(/create table public\./i);
    expect(migration).not.toMatch(/add column/i);
    expect(migration).not.toMatch(/create type/i);
  });

  it("keeps Admissions RLS unchanged and does not grant Academics table SELECT", () => {
    expect(migration).not.toMatch(/create policy/i);
    expect(migration).not.toMatch(/alter policy/i);
    expect(migration).not.toMatch(/grant select on table public\.admission_/i);
    expect(migration).not.toMatch(/is_admissions_active_staff\(\)\s*or\s*public\.is_academic_admin/i);
  });

  it("requires Academics admin for bridge RPCs and Admissions manager for original wrapper", () => {
    expect(migration).toContain("is_academic_admin()");
    expect(migration).toContain("is_admissions_confirmation_manager()");
    expect(migration).toMatch(
      /revoke all on function public\._finalize_admission_student_handover_core[\s\S]*from public, anon, authenticated/,
    );
  });

  it("blocks Academics mapping writes and documents offering-level mapping", () => {
    expect(migration).toContain("Does NOT grant Academics write on admission_offering_academic_mappings");
    expect(migration).toContain("Does NOT implement per-student Section allocation");
    expect(migration).toContain("This academic mapping applies to this admissions intake");
    expect(migration).not.toMatch(
      /insert into public\.admission_offering_academic_mappings/i,
    );
    expect(migration).not.toMatch(
      /update public\.admission_offering_academic_mappings/i,
    );
  });

  it("reuses shared finalize core from both wrappers", () => {
    expect(migration).toMatch(
      /function public\.finalize_admission_student_handover[\s\S]*_finalize_admission_student_handover_core/,
    );
    expect(migration).toMatch(
      /function public\.academics_finalize_admission_student_handover[\s\S]*_finalize_admission_student_handover_core/,
    );
  });

  it("derives Academics identity from Admissions state and rejects caller-chosen users", () => {
    const academics = migration.slice(
      migration.indexOf("create or replace function public.academics_finalize_admission_student_handover"),
      migration.indexOf("revoke all on function public.academics_finalize_admission_student_handover"),
    );
    const admissions = migration.slice(
      migration.indexOf("create or replace function public.finalize_admission_student_handover"),
      migration.indexOf("revoke all on function public.finalize_admission_student_handover"),
    );
    expect(academics).toContain(
      "coalesce(v_handover.resolved_user_id, v_handover.user_id, v_applicant.user_id)",
    );
    expect(academics).toContain("v_expected_user_id := v_applicant.user_id");
    expect(academics).toContain(
      "ACADEMICS_VALIDATION: Admissions identity resolution is required before activation",
    );
    expect(academics).toContain(
      "ACADEMICS_VALIDATION: resolved student identity does not match Admissions",
    );
    expect(academics).toContain("p_user_id is distinct from v_expected_user_id");
    expect(academics).toMatch(
      /_finalize_admission_student_handover_core\(\s*p_confirmation_id,\s*v_expected_user_id,/,
    );
    expect(academics).not.toMatch(
      /_finalize_admission_student_handover_core\(\s*p_confirmation_id,\s*p_user_id,/,
    );
    expect(academics).toContain("is_academic_admin()");
    expect(academics).toContain("and institution_id = v_inst");
    expect(admissions).toMatch(
      /_finalize_admission_student_handover_core\(\s*p_confirmation_id,\s*p_user_id,/,
    );
    expect(admissions).toContain("is_admissions_confirmation_manager()");
  });

  it("keeps can_activate false without a trusted Admissions user and does not mark that row Ready", () => {
    expect(migration).toContain(
      "and coalesce(h.resolved_user_id, h.user_id, a.user_id) is not null",
    );
    expect(migration).toContain(
      "and coalesce(h.resolved_user_id, h.user_id, a.user_id) is null",
    );
    expect(migration).toContain("then 'EXCEPTIONS'");
    expect(migration).toContain(
      "Admissions identity resolution is required before activation",
    );
    expect(migration).toContain("'HANDOVER_ACTIVATED_BY_ACADEMICS'");
    expect(migration).toContain("NEEDS_REVIEW");
    expect(migration).toContain("IDENTITY_%");
  });

  it("preserves awarding-university mapping contract from main", () => {
    expect(migration).toContain("awarding_university_id = v_conf.awarding_university_id");
    expect(migration).toContain(
      "Academic mapping is not configured for the confirmed awarding university.",
    );
    expect(migration).toContain(
      "m.awarding_university_id is not distinct from c.awarding_university_id",
    );
  });
});

