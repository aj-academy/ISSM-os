import { describe, expect, it } from "vitest";
import {
  EXPECTED_TABLES,
  liveIdentitiesConfigured,
  loadTestFixtures,
  signInIdentity,
} from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live schema objects", () => {
  it("expected application tables exist", async () => {
    const admin = await signInIdentity("superAdmin");
    for (const table of EXPECTED_TABLES) {
      const { error } = await admin.from(table).select("*", { count: "exact", head: true });
      expect(error, table).toBeNull();
    }
  }, 120_000);

  it("email.events remains disabled", async () => {
    const admin = await signInIdentity("superAdmin");
    const { data, error } = await admin.from("app_settings").select("value").eq("key", "email.events").maybeSingle();
    expect(error).toBeNull();
    expect(data?.value).toBeTruthy();
    for (const [key, value] of Object.entries(data?.value as Record<string, unknown>)) {
      expect(value, key).toBe(false);
    }
  });
});

describe.skipIf(!liveIdentitiesConfigured())("live RLS checks", () => {
  it("AUTH-F07 student cannot query all application users", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");
    const { data, error } = await student.from("users").select("id");
    expect(error).toBeNull();
    expect((data ?? []).map((row) => row.id)).toEqual([fixtures.studentA.user_id]);
  });

  it("student A cannot read student B profile, enrolment, notifications", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");

    const profiles = await student.from("student_profiles").select("id");
    expect(profiles.error).toBeNull();
    expect((profiles.data ?? []).map((row) => row.id)).toEqual([fixtures.studentA.id]);

    const otherProfile = await student.from("student_profiles").select("id").eq("id", fixtures.studentB.id);
    expect(otherProfile.data ?? []).toEqual([]);

    const enrolments = await student.from("student_academic_enrolments").select("id");
    expect((enrolments.data ?? []).map((row) => row.id)).toEqual([fixtures.enrolmentA.id]);

    const otherEnrolment = await student
      .from("student_academic_enrolments")
      .select("id")
      .eq("id", fixtures.enrolmentB.id);
    expect(otherEnrolment.data ?? []).toEqual([]);

    const inbox = await student.from("notifications").select("id, user_id");
    expect(inbox.error).toBeNull();
    expect((inbox.data ?? []).every((row) => row.user_id === fixtures.studentA.user_id)).toBe(true);
  });

  it("student cannot change roles, write audit, view email deliveries, create mappings or timetable", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");

    const roleInsert = await student.from("user_roles").insert({
      user_id: fixtures.studentA.user_id,
      role_id: fixtures.studentA.id,
      status: "ACTIVE",
    });
    expect(roleInsert.error).toBeTruthy();

    const auditInsert = await student.from("audit_logs").insert({
      institution_id: fixtures.programmeA.id,
      action: "TEST",
      entity_type: "users",
    });
    expect(auditInsert.error).toBeTruthy();

    const deliveries = await student.from("email_deliveries").select("id");
    expect(deliveries.data ?? []).toEqual([]);

    const assignment = await student.from("faculty_assignments").insert({
      institution_id: fixtures.programmeA.id,
      faculty_profile_id: fixtures.facultyA.id,
      subject_id: fixtures.assignmentA.subject_id,
      programme_id: fixtures.assignmentA.programme_id,
      batch_id: fixtures.assignmentA.batch_id,
      semester_id: fixtures.assignmentA.semester_id,
      section_id: fixtures.assignmentA.section_id,
    });
    expect(assignment.error).toBeTruthy();

    const timetable = await student.from("timetable_entries").insert({
      institution_id: fixtures.programmeA.id,
      faculty_assignment_id: fixtures.assignmentA.id,
      schedule_type: "WEEKLY",
      day_of_week: 1,
      effective_from: "2026-01-01",
      start_time: "09:00",
      end_time: "10:00",
      status: "DRAFT",
    });
    expect(timetable.error).toBeTruthy();
  });

  it("student cannot invoke privileged fan-out or email worker RPC", async () => {
    const student = await signInIdentity("studentA");
    const fanout = await student.rpc("record_notification_event_fanout", {
      p_event_key: "TIMETABLE_CREATED",
      p_source_entity_type: "TIMETABLE_ENTRY",
      p_source_entity_id: "00000000-0000-0000-0000-000000000000",
      p_assignment_ids: [],
      p_title: "x",
      p_body_text: "x",
      p_cta_student: "/academics/student",
      p_cta_faculty: "/academics/faculty",
      p_importance: "NORMAL",
      p_template_key: "timetable.created.v1",
      p_metadata: {},
    });
    expect(fanout.error).toBeTruthy();

    const claim = await student.rpc("claim_email_deliveries", { p_limit: 1 });
    expect(claim.error).toBeTruthy();

    const recipients = await student.rpc("timetable_recipient_user_ids", {
      p_faculty_assignment_id: "00000000-0000-0000-0000-000000000000",
    });
    expect(recipients.error).toBeTruthy();
  });

  it("faculty A cannot access section B student, faculty B timetable, or self-assign", async () => {
    const fixtures = await loadTestFixtures();
    const faculty = await signInIdentity("facultyA");

    const otherStudent = await faculty.from("student_profiles").select("id").eq("id", fixtures.studentB.id);
    expect(otherStudent.data ?? []).toEqual([]);

    const otherEnrolment = await faculty
      .from("student_academic_enrolments")
      .select("id")
      .eq("id", fixtures.enrolmentB.id);
    expect(otherEnrolment.data ?? []).toEqual([]);

    const mappedStudent = await faculty.from("student_profiles").select("id").eq("id", fixtures.studentA.id);
    expect((mappedStudent.data ?? []).map((row) => row.id)).toEqual([fixtures.studentA.id]);

    const assignments = await faculty.from("faculty_assignments").select("id");
    expect((assignments.data ?? []).map((row) => row.id)).toEqual([fixtures.assignmentA.id]);

    const otherTimetable = await faculty
      .from("timetable_entries")
      .select("id")
      .eq("faculty_assignment_id", fixtures.assignmentB.id);
    expect(otherTimetable.data ?? []).toEqual([]);

    const selfAssign = await faculty.from("faculty_assignments").insert({
      institution_id: fixtures.programmeA.id,
      faculty_profile_id: fixtures.facultyA.id,
      subject_id: fixtures.assignmentB.subject_id,
      programme_id: fixtures.assignmentA.programme_id,
      batch_id: fixtures.assignmentA.batch_id,
      semester_id: fixtures.assignmentA.semester_id,
      section_id: fixtures.assignmentA.section_id,
    });
    expect(selfAssign.error).toBeTruthy();

    const timetable = await faculty.from("timetable_entries").insert({
      institution_id: fixtures.programmeA.id,
      faculty_assignment_id: fixtures.assignmentA.id,
      schedule_type: "ONE_OFF",
      specific_date: "2026-02-02",
      start_time: "09:00",
      end_time: "10:00",
      status: "DRAFT",
    });
    expect(timetable.error).toBeTruthy();
  });

  it("coordinator A cannot access programme B enrolments, mappings, or timetable", async () => {
    const fixtures = await loadTestFixtures();
    const coordinator = await signInIdentity("coordinatorProgrammeA");

    const enrolments = await coordinator.from("student_academic_enrolments").select("id, programme_id");
    expect(enrolments.error).toBeNull();
    expect((enrolments.data ?? []).every((row) => row.programme_id === fixtures.programmeA.id)).toBe(true);
    expect((enrolments.data ?? []).some((row) => row.id === fixtures.enrolmentB.id)).toBe(false);

    const mappings = await coordinator.from("faculty_assignments").select("id, programme_id");
    expect((mappings.data ?? []).every((row) => row.programme_id === fixtures.programmeA.id)).toBe(true);
    expect((mappings.data ?? []).some((row) => row.id === fixtures.assignmentB.id)).toBe(false);

    const otherTimetable = await coordinator
      .from("timetable_entries")
      .select("id")
      .eq("faculty_assignment_id", fixtures.assignmentB.id);
    expect(otherTimetable.data ?? []).toEqual([]);
  });

  it("inactive student cannot read protected academic rows", async () => {
    const inactive = await signInIdentity("inactiveStudent");

    const profiles = await inactive.from("student_profiles").select("id");
    expect(profiles.data ?? []).toEqual([]);

    const enrolments = await inactive.from("student_academic_enrolments").select("id");
    expect(enrolments.data ?? []).toEqual([]);

    const users = await inactive.from("users").select("id");
    expect(users.data ?? []).toEqual([]);

    const ownId = await inactive.rpc("current_student_profile_id");
    expect(ownId.data).toBeNull();
  });
});
