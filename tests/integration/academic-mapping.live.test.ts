import { describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  loadTestFixtures,
  resetTestFixtures,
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

  it("progresses ACTIVE enrolment atomically and rolls back on failure", async () => {
    const fixtures = await loadTestFixtures();
    const admin = await signInIdentity("superAdmin");
    const { data: current, error: currentError } = await admin
      .from("student_academic_enrolments")
      .select("id, programme_id, batch_id, semester_id, section_id, specialization_id, status, effective_from")
      .eq("student_profile_id", fixtures.studentB.id)
      .eq("status", "ACTIVE")
      .single();
    expect(currentError).toBeNull();
    expect(current?.status).toBe("ACTIVE");

    const progressFrom = addDays(current!.effective_from ?? "2026-01-01", 1);
    const restoreFrom = addDays(progressFrom, 1);

    const failed = await admin.rpc("progress_student_enrolment", {
      p_student_profile_id: fixtures.studentB.id,
      p_programme_id: current!.programme_id,
      p_batch_id: current!.batch_id,
      p_semester_id: current!.semester_id,
      p_section_id: fixtures.enrolmentA.section_id,
      p_specialization_id: current!.specialization_id,
      p_effective_from: progressFrom,
      p_change_reason: "PHASE_8B_ROLLBACK",
    });
    expect(failed.error).toBeTruthy();

    const { data: afterFailure } = await admin
      .from("student_academic_enrolments")
      .select("id, status")
      .eq("student_profile_id", fixtures.studentB.id);
    const activeAfterFailure = (afterFailure ?? []).filter((row) => row.status === "ACTIVE");
    expect(activeAfterFailure.map((row) => row.id)).toEqual([current!.id]);
    expect((afterFailure ?? []).find((row) => row.id === current!.id)?.status).toBe("ACTIVE");

    const { data: institution } = await admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const { data: existingSection } = await admin
      .from("sections")
      .select("id")
      .eq("name", "TEST_SECTION_B2")
      .eq("batch_id", current!.batch_id)
      .eq("semester_id", current!.semester_id)
      .maybeSingle();
    let extraSectionId = existingSection?.id as string | undefined;
    if (!extraSectionId) {
      const inserted = await admin
        .from("sections")
        .insert({
          institution_id: institution?.id,
          batch_id: current!.batch_id,
          semester_id: current!.semester_id,
          name: "TEST_SECTION_B2",
          code: "TEST_SEC_B2",
          status: "ACTIVE",
        })
        .select("id")
        .single();
      expect(inserted.error).toBeNull();
      extraSectionId = inserted.data?.id;
    }

    const { data: homeSection } = await admin
      .from("sections")
      .select("id")
      .eq("name", "TEST_SECTION_B")
      .eq("batch_id", current!.batch_id)
      .eq("semester_id", current!.semester_id)
      .maybeSingle();
    expect(homeSection?.id).toBeTruthy();

    try {
      const progressed = await admin.rpc("progress_student_enrolment", {
        p_student_profile_id: fixtures.studentB.id,
        p_programme_id: current!.programme_id,
        p_batch_id: current!.batch_id,
        p_semester_id: current!.semester_id,
        p_section_id: extraSectionId,
        p_specialization_id: current!.specialization_id,
        p_effective_from: progressFrom,
        p_change_reason: "PHASE_8B_PROGRESS",
      });
      expect(progressed.error).toBeNull();
      expect(progressed.data).toBeTruthy();

      const { data: afterProgress } = await admin
        .from("student_academic_enrolments")
        .select("id, status, section_id")
        .eq("student_profile_id", fixtures.studentB.id);
      const active = (afterProgress ?? []).filter((row) => row.status === "ACTIVE");
      expect(active).toHaveLength(1);
      expect(active[0]?.section_id).toBe(extraSectionId);
      expect((afterProgress ?? []).find((row) => row.id === current!.id)?.status).toBe("CLOSED");
    } finally {
      const { data: latestActive } = await admin
        .from("student_academic_enrolments")
        .select("id, section_id")
        .eq("student_profile_id", fixtures.studentB.id)
        .eq("status", "ACTIVE")
        .maybeSingle();
      if (latestActive?.section_id && latestActive.section_id !== homeSection?.id) {
        const restore = await admin.rpc("progress_student_enrolment", {
          p_student_profile_id: fixtures.studentB.id,
          p_programme_id: current!.programme_id,
          p_batch_id: current!.batch_id,
          p_semester_id: current!.semester_id,
          p_section_id: homeSection!.id,
          p_specialization_id: current!.specialization_id,
          p_effective_from: restoreFrom,
          p_change_reason: "PHASE_8B_RESTORE",
        });
        expect(restore.error).toBeNull();
      }
      // Keep SECURITY Student B at a single ACTIVE enrolment for sibling live RLS contracts.
      const { data: closedRows } = await admin
        .from("student_academic_enrolments")
        .select("id")
        .eq("student_profile_id", fixtures.studentB.id)
        .neq("status", "ACTIVE");
      for (const row of closedRows ?? []) {
        const { data: attendance } = await admin
          .from("academic_attendance_entries")
          .select("id")
          .eq("student_enrolment_id", row.id);
        for (const entry of attendance ?? []) {
          await admin
            .from("academic_attendance_correction_requests")
            .delete()
            .eq("attendance_entry_id", entry.id);
          await admin.from("academic_attendance_entries").delete().eq("id", entry.id);
        }
        await admin.from("student_academic_enrolments").delete().eq("id", row.id);
      }
      resetTestFixtures();
    }
  });
});

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
