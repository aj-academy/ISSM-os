import { describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  loadTestFixtures,
  signInIdentity,
} from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live academic enrolment and mapping checks", () => {
  it("ENR-03 only one ACTIVE enrolment per student", async () => {
    const fixtures = await loadTestFixtures();
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const duplicate = await fixtures.admin.from("student_academic_enrolments").insert({
      institution_id: institution?.id,
      student_profile_id: fixtures.studentA.id,
      programme_id: fixtures.enrolmentA.programme_id,
      batch_id: fixtures.assignmentA.batch_id,
      semester_id: fixtures.assignmentA.semester_id,
      section_id: fixtures.enrolmentA.section_id,
      status: "ACTIVE",
      effective_from: "2026-02-01",
    });
    expect(duplicate.error).toBeTruthy();
  });

  it("ENR-09 Student A cannot query Student B enrolment", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");
    const { data } = await student.from("student_academic_enrolments").select("id").eq("id", fixtures.enrolmentB.id);
    expect(data ?? []).toEqual([]);
  });

  it("MAP-02 exact duplicate ACTIVE assignment is blocked", async () => {
    const fixtures = await loadTestFixtures();
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const duplicate = await fixtures.admin.from("faculty_assignments").insert({
      institution_id: institution?.id,
      faculty_profile_id: fixtures.facultyA.id,
      subject_id: fixtures.assignmentA.subject_id,
      programme_id: fixtures.assignmentA.programme_id,
      batch_id: fixtures.assignmentA.batch_id,
      semester_id: fixtures.assignmentA.semester_id,
      section_id: fixtures.assignmentA.section_id,
      status: "ACTIVE",
      effective_from: "2026-02-01",
    });
    expect(duplicate.error).toBeTruthy();
  });

  it("MAP-05 faculty sees only own assignments", async () => {
    const fixtures = await loadTestFixtures();
    const faculty = await signInIdentity("facultyA");
    const { data } = await faculty.from("faculty_assignments").select("id");
    expect((data ?? []).map((row) => row.id)).toEqual([fixtures.assignmentA.id]);
  });

  it("MAP-12 student cannot query faculty_assignments", async () => {
    const student = await signInIdentity("studentA");
    const { data } = await student.from("faculty_assignments").select("id");
    expect(data ?? []).toEqual([]);
  });

  it("student cannot invoke enrolment progression", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");
    const result = await student.rpc("progress_student_enrolment", {
      p_student_profile_id: fixtures.studentA.id,
      p_programme_id: fixtures.assignmentB.programme_id,
      p_batch_id: fixtures.assignmentB.batch_id,
      p_semester_id: fixtures.assignmentB.semester_id,
      p_section_id: fixtures.assignmentB.section_id,
      p_specialization_id: null,
      p_effective_from: "2026-06-01",
      p_change_reason: "TEST",
    });
    expect(result.error).toBeTruthy();
  });

  it("MAP-09 coordinator scope is enforced on enrolments", async () => {
    const fixtures = await loadTestFixtures();
    const coordinator = await signInIdentity("coordinatorProgrammeA");
    const { data } = await coordinator.from("student_academic_enrolments").select("id, programme_id");
    expect((data ?? []).every((row) => row.programme_id === fixtures.programmeA.id)).toBe(true);
    expect((data ?? []).some((row) => row.id === fixtures.enrolmentB.id)).toBe(false);
  });

  it("invalid hierarchy is rejected", async () => {
    const fixtures = await loadTestFixtures();
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const invalid = await fixtures.admin.from("student_academic_enrolments").insert({
      institution_id: institution?.id,
      student_profile_id: fixtures.studentB.id,
      programme_id: fixtures.programmeA.id,
      batch_id: fixtures.assignmentB.batch_id,
      semester_id: fixtures.assignmentA.semester_id,
      section_id: fixtures.enrolmentA.section_id,
      status: "CLOSED",
      effective_from: "2026-01-01",
      effective_to: "2026-01-02",
    });
    expect(invalid.error).toBeTruthy();
  });
});
