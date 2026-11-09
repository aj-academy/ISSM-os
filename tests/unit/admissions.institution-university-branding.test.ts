import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration =
  "supabase/migrations/20261101130000_academics_edit_assigned_awarding_university.sql";

describe("admissions institution-wide university branding", () => {
  it("ships academics correction RPC with authz, reason, and enrolment update", () => {
    expect(existsSync(path.resolve(process.cwd(), migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toContain("update_confirmed_student_awarding_university");
    expect(
      read("supabase/migrations/20261101140000_admissions_institution_wide_operational_visibility.sql"),
    ).toContain("admissions_operational_row_visible");
    expect(sql).toContain("is_academic_admin()");
    expect(sql).toContain("reason must be at least 10 characters");
    expect(sql).toContain("student_academic_enrolments");
    expect(sql).toContain("snapshot_awarding_university_name");
    expect(sql).toContain("CONFIRMED_STUDENT_AWARDING_UNIVERSITY_UPDATED");
    expect(sql).toContain("grant execute on function public.update_confirmed_student_awarding_university");
    expect(sql).not.toMatch(/student_profiles[\s\S]{0,120}insert into/i);
  });

  it("allows confirmation managers to assign the first awarding university", () => {
    const sql = read(migration);
    expect(sql).toContain("is_admissions_confirmation_manager()");
    expect(sql).toContain("v_before.awarding_university_id is null");
  });

  it("wires academics handover correction UI and service", () => {
    const handover = read("src/components/academic/academics-admissions-handover-workspace.tsx");
    const service = read("src/server/services/academic-mapping/admissions-handover.ts");
    const actions = read("src/server/actions/academics-admission-handover.ts");
    expect(handover).toContain("updateConfirmedStudentAwardingUniversityAction");
    expect(handover).toContain("Correct assigned university");
    expect(service).toContain("updateConfirmedStudentAwardingUniversity");
    expect(actions).toContain("updateConfirmedStudentAwardingUniversityAction");
  });

  it("keeps optional intake university in lead convert and create forms", () => {
    const validation = read("src/lib/validation/admissions.ts");
    expect(validation).not.toMatch(
      /admissionLeadConvertSchema[\s\S]*?if \(!value\.awardingUniversityId\)/,
    );
    const leadCrm = read("src/components/admissions/lead-crm-workspace.tsx");
    const apps = read("src/components/admissions/applications-workspace.tsx");
    expect(leadCrm).toContain("Optional — assign at confirmation");
    expect(apps).toContain("Optional — assign at confirmation");
  });
});
