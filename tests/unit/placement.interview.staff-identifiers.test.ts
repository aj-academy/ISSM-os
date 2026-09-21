import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const hotfixPath =
  "supabase/migrations/20260921140000_placement_interview_staff_identifiers.sql";
const foundationPath =
  "supabase/migrations/20260921120000_placement_interview_management.sql";
const service = read("src/server/services/placement/interviews.ts");
const workspace = read("src/components/placement/interview-workspace.tsx");
const hotfix = read(hotfixPath);
const foundation = read(foundationPath);

describe("placement interview staff identifiers hotfix", () => {
  it("adds an additive SECURITY DEFINER staff identifier RPC without editing the foundation migration", () => {
    expect(existsSync(path.resolve(process.cwd(), hotfixPath))).toBe(true);
    expect(hotfix).toContain(
      "create or replace function public.list_placement_interview_appointment_identifiers",
    );
    expect(hotfix).toContain("security definer");
    expect(hotfix).toContain("set search_path = public");
    expect(hotfix).toContain("placement_interview_require_operator()");
    expect(hotfix).toContain("p_session_id");
    expect(hotfix).not.toContain("p_student_id");
    expect(hotfix).not.toContain("p_institution_id");
    expect(foundation).not.toContain("list_placement_interview_appointment_identifiers");
  });

  it("resolves identifiers through appointment → P7 candidate → student_profiles", () => {
    expect(hotfix).toContain("from public.placement_interview_appointments a");
    expect(hotfix).toContain("join public.placement_selection_candidates c");
    expect(hotfix).toContain("c.id = a.candidate_id");
    expect(hotfix).toContain("c.stage_id = a.stage_id");
    expect(hotfix).toContain("c.student_id = a.student_id");
    expect(hotfix).toContain("c.institution_id = a.institution_id");
    expect(hotfix).toContain("join public.student_profiles sp");
    expect(hotfix).toContain("sp.id = c.student_id");
    expect(hotfix).toContain("sp.institution_id = a.institution_id");
    expect(hotfix).toContain("a.institution_id = v_inst");
    expect(hotfix).toContain("PLACEMENT_INTERVIEW_NOT_FOUND");
  });

  it("returns only approved identifier fields", () => {
    expect(hotfix).toContain("appointment_id");
    expect(hotfix).toContain("candidate_id");
    expect(hotfix).toContain("student_id");
    expect(hotfix).toContain("register_number");
    expect(hotfix).toContain("full_name");
    expect(hotfix).not.toContain("email");
    expect(hotfix).not.toContain("phone");
    expect(hotfix).not.toContain("date_of_birth");
    expect(hotfix).not.toContain("address");
    expect(hotfix).not.toContain("guardian");
    expect(hotfix).not.toContain("recommendation");
    expect(hotfix).not.toContain("overall_rating");
  });

  it("does not broaden student_profiles RLS for placement operators", () => {
    expect(hotfix).not.toMatch(/create policy[\s\S]*student_profiles/i);
    expect(hotfix).not.toContain("is_placement_operator()");
    expect(hotfix).toContain("placement_interview_require_operator()");
  });

  it("grants execute only to authenticated and revokes public/anon", () => {
    expect(hotfix).toMatch(
      /revoke all on function public\.list_placement_interview_appointment_identifiers\(uuid\)[\s\S]*from public, anon/,
    );
    expect(hotfix).toContain(
      "grant execute on function public.list_placement_interview_appointment_identifiers(uuid)",
    );
    expect(hotfix).toContain("to authenticated");
  });

  it("wires staff appointment list to the RPC and drops student_profiles nest", () => {
    expect(service).toContain("list_placement_interview_appointment_identifiers");
    expect(service).toContain("listStaffAppointmentIdentifiers");
    expect(service).not.toContain(
      "student_profiles!placement_interview_appointments_student_id_fkey",
    );
    expect(service).toContain(
      "placement_interview_sessions!placement_interview_appointments_session_id_fkey",
    );
    expect(service).toContain("list_own_placement_interview_schedule");
    expect(workspace).toContain("appointmentStudentLabel");
    expect(workspace).toContain("register_number");
    expect(workspace).toContain("full_name");
  });

  it("keeps the student-safe schedule RPC private-field free", () => {
    expect(foundation).toContain("list_own_placement_interview_schedule");
    const start = foundation.indexOf(
      "create or replace function public.list_own_placement_interview_schedule",
    );
    const next = foundation.indexOf("create or replace function public.", start + 10);
    const studentFn = foundation.slice(start, next === -1 ? undefined : next);
    expect(studentFn).not.toContain("recommendation");
    expect(studentFn).not.toContain("overall_rating");
    expect(studentFn).not.toContain("strengths");
    expect(studentFn).not.toContain("operational_notes");
    expect(studentFn).not.toContain("email");
    expect(studentFn).not.toContain("phone");
  });
});
