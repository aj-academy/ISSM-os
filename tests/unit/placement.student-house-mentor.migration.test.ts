import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20261009120000_placement_student_house_mentor.sql";
const migration = read(migrationPath);
const qualifications = read("supabase/migrations/20261003120000_placement_student_qualifications.sql");
const owned = read("supabase/migrations/20261003200000_placement_owned_students.sql");
const journey = read("supabase/migrations/20261006150000_placement_journey_identity.sql");
const companies = read("supabase/migrations/20260916104500_placements_companies.sql");
const academicsSyllabi = read("supabase/migrations/20261008120000_academics_subject_syllabi.sql");

const HOUSES = [
  "Phoenix",
  "Peregrine",
  "Pegasus",
  "Raptors",
  "Cerberus",
  "Loxodont",
  "Leviathans",
  "Cretanbull",
  "T-rex",
  "Centaurs",
] as const;

function constraintBody(source: string, name: string) {
  const marker = `constraint ${name}`;
  const start = source.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const checkAt = source.indexOf("check (", start);
  expect(checkAt).toBeGreaterThan(start);
  let depth = 0;
  for (let i = checkAt + "check (".length - 1; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "(") depth += 1;
    if (ch === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(checkAt, i + 1);
    }
  }
  throw new Error(`Could not parse constraint ${name}`);
}

describe("placement student house + mentor foundation migration", () => {
  it("is a new additive file after academics syllabi and does not rewrite applied migrations", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
    expect(migrationPath).toContain("20261009120000");
    expect(qualifications).not.toContain("placement_mentors");
    expect(qualifications).not.toContain("add column house");
    expect(owned).not.toContain("placement_mentors");
    expect(journey).not.toContain("'house'");
    expect(journey).not.toContain("'mentorId'");
    expect(academicsSyllabi).not.toContain("placement_mentors");
    expect(migration).not.toMatch(/\bdrop table\b/i);
    expect(migration).not.toMatch(/\bdelete from public\.placement_/i);
    expect(migration).not.toContain("update public.placement_student_qualifications");
    expect(migration).not.toContain("alter table public.student_profiles");
    expect(migration).not.toContain("create table public.student_profiles");
    expect(migration).not.toMatch(/\badmissions_/i);
  });

  it("adds nullable house with the exact ten-value CHECK and accepts NULL", () => {
    expect(migration).toContain("add column house text");
    const houseCheck = constraintBody(migration, "placement_student_qualifications_house_check");
    expect(houseCheck).toContain("house is null");
    for (const house of HOUSES) {
      expect(houseCheck).toContain(`'${house}'`);
    }
    expect(houseCheck).not.toContain("Not Assigned");
    expect(migration).not.toContain("create table public.placement_houses");
  });

  it("rejects inventing free-text house values outside the CHECK list", () => {
    const houseCheck = constraintBody(migration, "placement_student_qualifications_house_check");
    expect(houseCheck).not.toContain("Other");
    expect(houseCheck).not.toContain("House of");
    expect(HOUSES).toHaveLength(10);
  });

  it("creates placement_mentors with ACTIVE/INACTIVE status and active-name uniqueness", () => {
    expect(migration).toContain("create table public.placement_mentors");
    expect(migration).toContain("mentor_name text not null");
    expect(migration).toContain("status text not null default 'ACTIVE'");
    expect(constraintBody(migration, "placement_mentors_status_check")).toContain("'ACTIVE'");
    expect(constraintBody(migration, "placement_mentors_status_check")).toContain("'INACTIVE'");
    expect(constraintBody(migration, "placement_mentors_name_not_blank")).toContain(
      "length(btrim(mentor_name)) > 0",
    );
    expect(migration).toContain("placement_mentors_institution_active_name_uidx");
    expect(migration).toContain("where status = 'ACTIVE'");
    expect(migration).toContain("lower(btrim(mentor_name))");
    expect(migration).toContain("created_at timestamptz not null default now()");
    expect(migration).toContain("updated_at timestamptz not null default now()");
    expect(migration).toContain("created_by uuid references public.users");
    expect(migration).toContain("updated_by uuid references public.users");
    expect(migration).toContain("set_updated_at");
  });

  it("enforces same-institution mentor assignment via composite FK ON DELETE RESTRICT", () => {
    expect(migration).toContain("add column mentor_id uuid");
    expect(migration).toContain("constraint placement_mentors_id_institution_key");
    expect(migration).toContain("unique (id, institution_id)");
    expect(migration).toContain("placement_student_qualifications_mentor_institution_fkey");
    expect(migration).toContain("foreign key (mentor_id, institution_id)");
    expect(migration).toContain("references public.placement_mentors (id, institution_id)");
    expect(migration).toContain("on delete restrict");
  });

  it("forces operator RLS and blocks unrestricted DELETE", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_placement_operator()");
    expect(migration).toContain("current_app_user_institution_id()");
    expect(migration).toContain("grant select, insert, update on table public.placement_mentors");
    expect(migration).not.toMatch(/grant delete on table public\.placement_mentors/i);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_mentors[\s\S]*for delete/i,
    );
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_mentors[\s\S]*using\s*\(\s*true\s*\)/i,
    );
    expect(migration).toContain("No DELETE grant and no DELETE policy");
    // Follows companies operator pattern, not the original super-admin-only companies file alone.
    expect(companies).toContain("create table public.placement_companies");
  });

  it("extends list_placement_student_dataset jsonb without dropping existing fields", () => {
    expect(migration).toContain("create or replace function public.list_placement_student_dataset()");
    expect(migration).toContain("returns jsonb");
    expect(migration).toContain("security definer");
    expect(migration).toContain("is_placement_operator()");
    for (const key of [
      "'studentId'",
      "'name'",
      "'campus'",
      "'year'",
      "'specialization'",
      "'section'",
      "'tenthPercentage'",
      "'twelfthPercentage'",
      "'ugDegree'",
      "'ugCollege'",
      "'ugCgpa'",
      "'ugPercentage'",
      "'mbaSemester1'",
      "'mbaSemester2'",
      "'mbaSemester3'",
      "'mbaSemester4'",
    ]) {
      expect(migration).toContain(key);
    }
    expect(migration).toContain("'house'");
    expect(migration).toContain("'mentorId'");
    expect(migration).toContain("'mentorName'");
    expect(migration).toContain("'mentorStatus'");
    expect(migration).toContain("left join public.placement_mentors m");
    expect(journey).toContain("'studentId'");
    expect(journey).toContain("'mbaSemester4'");
  });

  it("does not auto-seed mentors without an explicit institution identifier", () => {
    expect(migration).toContain("NOT seeded");
    expect(migration).toContain("<ISSM_INSTITUTION_UUID>");
    expect(migration).toContain("Saravanan");
    expect(migration).toContain("Gayathri");
    expect(migration).toContain("Kaushik");
    // Seed SQL remains commented / templated — no live insert into placement_mentors.
    expect(migration).not.toMatch(
      /^\s*insert into public\.placement_mentors/im,
    );
  });

  it("preserves existing qualification RLS and does not alter Academics tables", () => {
    expect(migration).not.toContain("drop policy");
    expect(migration).not.toContain("alter table public.student_profiles");
    expect(migration).not.toContain("alter table public.faculty_profiles");
    expect(migration).not.toContain("create table public.student_profiles");
    expect(qualifications).toContain("placement_student_qualifications_select_operator");
  });
});
