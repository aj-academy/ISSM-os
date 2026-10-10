import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath =
  "supabase/migrations/20261010170000_academics_admission_handover_auth_bridge.sql";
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

