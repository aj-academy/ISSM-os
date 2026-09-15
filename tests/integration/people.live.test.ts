import { describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  loadTestFixtures,
  signInIdentity,
} from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live student/faculty/import checks", () => {
  it("STU-04 Student A JWT cannot select Student B profile", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");
    const { data } = await student.from("student_profiles").select("id").eq("id", fixtures.studentB.id);
    expect(data ?? []).toEqual([]);
  });

  it("STU-05 Student cannot list all student_profiles", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");
    const { data } = await student.from("student_profiles").select("id");
    expect((data ?? []).map((row) => row.id)).toEqual([fixtures.studentA.id]);
  });

  it("STU-02 duplicate register number is blocked", async () => {
    const fixtures = await loadTestFixtures();
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const duplicate = await fixtures.admin.from("student_profiles").insert({
      institution_id: institution?.id,
      user_id: fixtures.facultyA.user_id,
      register_number: "TEST-STU-A",
      full_name: "Duplicate",
      official_email: "duplicate-a@issm.test",
      status: "ACTIVE",
    });
    expect(duplicate.error).toBeTruthy();
  });

  it("FAC-02 duplicate employee ID is blocked", async () => {
    const fixtures = await loadTestFixtures();
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const duplicate = await fixtures.admin.from("faculty_profiles").insert({
      institution_id: institution?.id,
      user_id: fixtures.studentA.user_id,
      employee_id: "TEST-FAC-A",
      full_name: "Duplicate",
      official_email: "duplicate-fac@issm.test",
      status: "ACTIVE",
    });
    expect(duplicate.error).toBeTruthy();
  });

  it("FAC-03 Faculty can read own profile only", async () => {
    const fixtures = await loadTestFixtures();
    const faculty = await signInIdentity("facultyA");
    const { data } = await faculty.from("faculty_profiles").select("id");
    expect((data ?? []).map((row) => row.id)).toEqual([fixtures.facultyA.id]);
  });

  it("FAC-04 Faculty cannot dump unrelated student_profiles", async () => {
    const fixtures = await loadTestFixtures();
    const faculty = await signInIdentity("facultyA");
    const { data } = await faculty.from("student_profiles").select("id");
    expect((data ?? []).some((row) => row.id === fixtures.studentB.id)).toBe(false);
  });

  it("SEC-03 normal client cannot access import_job_rows", async () => {
    const student = await signInIdentity("studentA");
    const faculty = await signInIdentity("facultyA");
    expect((await student.from("import_job_rows").select("id")).data ?? []).toEqual([]);
    expect((await faculty.from("import_job_rows").select("id")).data ?? []).toEqual([]);
  });
});
