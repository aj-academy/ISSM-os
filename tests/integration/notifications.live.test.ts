import { describe, expect, it } from "vitest";
import {
  createLivePrivilegedClient,
  liveIdentitiesConfigured,
  liveSupabaseConfigured,
  loadTestFixtures,
  signInAndUserId,
  signInIdentity,
} from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live SECURITY DEFINER helpers", () => {
  it("current_student_profile_id is session-bound", async () => {
    const fixtures = await loadTestFixtures();
    const studentA = await signInIdentity("studentA");
    const studentB = await signInIdentity("studentB");
    const faculty = await signInIdentity("facultyA");

    expect((await studentA.rpc("current_student_profile_id")).data).toBe(fixtures.studentA.id);
    expect((await studentB.rpc("current_student_profile_id")).data).toBe(fixtures.studentB.id);
    expect((await faculty.rpc("current_student_profile_id")).data).toBeNull();
  });

  it("current_faculty_profile_id is session-bound", async () => {
    const fixtures = await loadTestFixtures();
    const facultyA = await signInIdentity("facultyA");
    const student = await signInIdentity("studentA");
    expect((await facultyA.rpc("current_faculty_profile_id")).data).toBe(fixtures.facultyA.id);
    expect((await student.rpc("current_faculty_profile_id")).data).toBeNull();
  });

  it("coordinator_has_scope cannot be elevated by caller parameters", async () => {
    const fixtures = await loadTestFixtures();
    const coordinatorA = await signInIdentity("coordinatorProgrammeA");
    const student = await signInIdentity("studentA");

    const own = await coordinatorA.rpc("coordinator_has_scope", {
      p_programme_id: fixtures.programmeA.id,
    });
    const other = await coordinatorA.rpc("coordinator_has_scope", {
      p_programme_id: fixtures.programmeB.id,
    });
    const forged = await student.rpc("coordinator_has_scope", {
      p_programme_id: fixtures.programmeA.id,
    });

    expect(own.data).toBe(true);
    expect(other.data).toBe(false);
    expect(forged.data).toBe(false);
  });

  it("faculty_has_assignment and faculty_can_access_student stay on auth.uid", async () => {
    const fixtures = await loadTestFixtures();
    const facultyA = await signInIdentity("facultyA");
    const facultyB = await signInIdentity("facultyB");

    const ownAssignment = await facultyA.rpc("faculty_has_assignment", {
      p_programme_id: fixtures.assignmentA.programme_id,
      p_batch_id: fixtures.assignmentA.batch_id,
      p_semester_id: fixtures.assignmentA.semester_id,
      p_section_id: fixtures.assignmentA.section_id,
      p_subject_id: fixtures.assignmentA.subject_id,
    });
    const otherAssignment = await facultyA.rpc("faculty_has_assignment", {
      p_programme_id: fixtures.assignmentB.programme_id,
      p_batch_id: fixtures.assignmentB.batch_id,
      p_semester_id: fixtures.assignmentB.semester_id,
      p_section_id: fixtures.assignmentB.section_id,
      p_subject_id: fixtures.assignmentB.subject_id,
    });
    const ownStudent = await facultyA.rpc("faculty_can_access_student", {
      p_student_profile_id: fixtures.studentA.id,
    });
    const otherStudent = await facultyA.rpc("faculty_can_access_student", {
      p_student_profile_id: fixtures.studentB.id,
    });
    const forged = await facultyB.rpc("faculty_can_access_student", {
      p_student_profile_id: fixtures.studentA.id,
    });

    expect(ownAssignment.data).toBe(true);
    expect(otherAssignment.data).toBe(false);
    expect(ownStudent.data).toBe(true);
    expect(otherStudent.data).toBe(false);
    expect(forged.data).toBe(false);
  });

  it("Phase 6 faculty-selector helpers do not dump unrelated faculty", async () => {
    const coordinatorA = await signInIdentity("coordinatorProgrammeA");
    const student = await signInIdentity("studentA");
    const options = await coordinatorA.rpc("list_faculty_mapping_options");
    expect(options.error).toBeNull();
    expect((options.data ?? []).length).toBeGreaterThan(0);

    const studentOptions = await student.rpc("list_faculty_mapping_options");
    expect(studentOptions.data ?? []).toEqual([]);
  });

  it("count_timetable_notification_recipients does not return user ids", async () => {
    const fixtures = await loadTestFixtures();
    const coordinator = await signInIdentity("coordinatorProgrammeA");
    const student = await signInIdentity("studentA");

    const allowed = await coordinator.rpc("count_timetable_notification_recipients", {
      p_faculty_assignment_id: fixtures.assignmentA.id,
    });
    const denied = await student.rpc("count_timetable_notification_recipients", {
      p_faculty_assignment_id: fixtures.assignmentA.id,
    });
    const other = await coordinator.rpc("count_timetable_notification_recipients", {
      p_faculty_assignment_id: fixtures.assignmentB.id,
    });

    expect(typeof allowed.data).toBe("number");
    expect(allowed.data).toBeGreaterThan(0);
    expect(denied.data).toBe(0);
    expect(other.data).toBe(0);
  });

  it("unauthorized callers cannot publish timetable", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");
    const faculty = await signInIdentity("facultyA");
    const result = await student.rpc("publish_timetable_with_notifications", {
      p_entry_id: fixtures.assignmentA.id,
      p_expected_version: 1,
    });
    const facultyResult = await faculty.rpc("publish_timetable_with_notifications", {
      p_entry_id: fixtures.assignmentA.id,
      p_expected_version: 1,
    });
    expect(result.error).toBeTruthy();
    expect(facultyResult.error).toBeTruthy();
  });
});

describe.skipIf(!liveSupabaseConfigured() || !liveIdentitiesConfigured())("live atomic timetable notifications", () => {
  it("publish commits business row, audit, event, and inbox together without email", async () => {
    const fixtures = await loadTestFixtures();
    const { client: superAdmin, userId } = await signInAndUserId("superAdmin");
    const admin = createLivePrivilegedClient();

    const { data: institution } = await admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const specificDate = "2099-06-15";
    const { data: existing } = await admin
      .from("timetable_entries")
      .select("id, status, version")
      .eq("faculty_assignment_id", fixtures.assignmentA.id)
      .eq("specific_date", specificDate)
      .eq("room", "TEST_ROOM_8B")
      .maybeSingle();

    let entryId = existing?.id as string | undefined;
    let version = existing?.version ?? 1;
    if (!entryId) {
      const inserted = await superAdmin
        .from("timetable_entries")
        .insert({
          institution_id: institution?.id,
          faculty_assignment_id: fixtures.assignmentA.id,
          schedule_type: "ONE_OFF",
          specific_date: specificDate,
          start_time: "07:00",
          end_time: "07:50",
          room: "TEST_ROOM_8B",
          notes: "DEVELOPMENT TEST DATA ONLY",
          status: "DRAFT",
          created_by: userId,
          updated_by: userId,
        })
        .select("id, version")
        .single();
      expect(inserted.error).toBeNull();
      entryId = inserted.data?.id;
      version = inserted.data?.version ?? 1;
    }

    if (existing?.status !== "PUBLISHED") {
      const published = await superAdmin.rpc("publish_timetable_with_notifications", {
        p_entry_id: entryId,
        p_expected_version: version,
      });
      expect(published.error).toBeNull();
    }

    const { data: entry } = await admin.from("timetable_entries").select("status").eq("id", entryId!).single();
    expect(entry?.status).toBe("PUBLISHED");

    const { data: audits } = await admin
      .from("audit_logs")
      .select("id")
      .eq("entity_id", entryId!)
      .eq("action", "TIMETABLE_PUBLISHED");
    expect((audits ?? []).length).toBeGreaterThan(0);

    const { data: events } = await admin
      .from("notification_events")
      .select("id")
      .eq("source_entity_id", entryId!)
      .eq("event_key", "TIMETABLE_CREATED");
    expect((events ?? []).length).toBeGreaterThan(0);

    const eventId = events?.[0]?.id;
    const { data: inboxA } = await admin
      .from("notifications")
      .select("id")
      .eq("event_id", eventId!)
      .eq("user_id", fixtures.studentA.user_id);
    const { data: inboxB } = await admin
      .from("notifications")
      .select("id")
      .eq("event_id", eventId!)
      .eq("user_id", fixtures.studentB.user_id);
    expect((inboxA ?? []).length).toBeGreaterThan(0);
    expect(inboxB ?? []).toEqual([]);

    const { count: emailCount } = await admin
      .from("email_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId!);
    expect(emailCount ?? 0).toBe(0);

    const studentA = await signInIdentity("studentA");
    const studentB = await signInIdentity("studentB");
    const seenA = await studentA.from("timetable_entries").select("id").eq("id", entryId!);
    const seenB = await studentB.from("timetable_entries").select("id").eq("id", entryId!);
    expect((seenA.data ?? []).length).toBe(1);
    expect(seenB.data ?? []).toEqual([]);
  });
});
