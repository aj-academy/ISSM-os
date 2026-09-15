import { describe, expect, it } from "vitest";
import {
  liveIdentitiesConfigured,
  loadTestFixtures,
  signInIdentity,
} from "../helpers/live-supabase";

describe.skipIf(!liveIdentitiesConfigured())("live timetable / RLS checks", () => {
  it("TT-PUB-01 DRAFT is invisible to student", async () => {
    const fixtures = await loadTestFixtures();
    const superAdmin = await signInIdentity("superAdmin");
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const { data: existing } = await fixtures.admin
      .from("timetable_entries")
      .select("id")
      .eq("room", "TEST_DRAFT_8B")
      .eq("specific_date", "2099-07-01")
      .maybeSingle();
    let draftId = existing?.id as string | undefined;
    if (!draftId) {
      const inserted = await superAdmin
        .from("timetable_entries")
        .insert({
          institution_id: institution?.id,
          faculty_assignment_id: fixtures.assignmentA.id,
          schedule_type: "ONE_OFF",
          specific_date: "2099-07-01",
          start_time: "08:00",
          end_time: "08:50",
          room: "TEST_DRAFT_8B",
          notes: "DEVELOPMENT TEST DATA ONLY",
          status: "DRAFT",
        })
        .select("id")
        .single();
      expect(inserted.error).toBeNull();
      draftId = inserted.data?.id;
    }

    const student = await signInIdentity("studentA");
    const { data } = await student.from("timetable_entries").select("id").eq("id", draftId);
    expect(data ?? []).toEqual([]);
  });

  it("TT-PUB-05 Student A cannot see Section B timetable", async () => {
    const fixtures = await loadTestFixtures();
    const student = await signInIdentity("studentA");
    const { data } = await student
      .from("timetable_entries")
      .select("id")
      .eq("faculty_assignment_id", fixtures.assignmentB.id);
    expect(data ?? []).toEqual([]);
  });

  it("SEC-TT-03 Coordinator cannot infer timetable outside scope", async () => {
    const fixtures = await loadTestFixtures();
    const coordinator = await signInIdentity("coordinatorProgrammeA");
    const { data } = await coordinator
      .from("timetable_entries")
      .select("id")
      .eq("faculty_assignment_id", fixtures.assignmentB.id);
    expect(data ?? []).toEqual([]);
  });

  it("invalid timetable time is rejected", async () => {
    const fixtures = await loadTestFixtures();
    const superAdmin = await signInIdentity("superAdmin");
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const invalid = await superAdmin.from("timetable_entries").insert({
      institution_id: institution?.id,
      faculty_assignment_id: fixtures.assignmentA.id,
      schedule_type: "ONE_OFF",
      specific_date: "2099-08-01",
      start_time: "10:00",
      end_time: "09:00",
      status: "DRAFT",
    });
    expect(invalid.error).toBeTruthy();
  });

  it("invalid weekly and one-off shapes are rejected", async () => {
    const fixtures = await loadTestFixtures();
    const superAdmin = await signInIdentity("superAdmin");
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const weeklyWithDate = await superAdmin.from("timetable_entries").insert({
      institution_id: institution?.id,
      faculty_assignment_id: fixtures.assignmentA.id,
      schedule_type: "WEEKLY",
      day_of_week: 1,
      specific_date: "2099-08-03",
      effective_from: "2099-08-03",
      start_time: "09:00",
      end_time: "10:00",
      status: "DRAFT",
    });
    const oneOffWithDay = await superAdmin.from("timetable_entries").insert({
      institution_id: institution?.id,
      faculty_assignment_id: fixtures.assignmentA.id,
      schedule_type: "ONE_OFF",
      day_of_week: 1,
      specific_date: "2099-08-04",
      start_time: "09:00",
      end_time: "10:00",
      status: "DRAFT",
    });
    expect(weeklyWithDate.error).toBeTruthy();
    expect(oneOffWithDay.error).toBeTruthy();
  });

  it("publish rejects stale versions and overlapping slots", async () => {
    const fixtures = await loadTestFixtures();
    const superAdmin = await signInIdentity("superAdmin");
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const specificDate = "2099-11-02";

    async function ensureDraft(room: string, start: string, end: string) {
      const { data: existing } = await superAdmin
        .from("timetable_entries")
        .select("id, status, version")
        .eq("faculty_assignment_id", fixtures.assignmentA.id)
        .eq("specific_date", specificDate)
        .eq("room", room)
        .maybeSingle();
      if (existing?.id) {
        return existing;
      }
      const inserted = await superAdmin
        .from("timetable_entries")
        .insert({
          institution_id: institution?.id,
          faculty_assignment_id: fixtures.assignmentA.id,
          schedule_type: "ONE_OFF",
          specific_date: specificDate,
          start_time: start,
          end_time: end,
          room,
          notes: "DEVELOPMENT TEST DATA ONLY",
          status: "DRAFT",
        })
        .select("id, status, version")
        .single();
      expect(inserted.error).toBeNull();
      return inserted.data!;
    }

    const first = await ensureDraft("TEST_CONFLICT_8B_A", "09:00", "10:00");
    const second = await ensureDraft("TEST_CONFLICT_8B_B", "09:30", "10:30");

    const stale = await superAdmin.rpc("publish_timetable_with_notifications", {
      p_entry_id: first.id,
      p_expected_version: (first.version ?? 1) + 99,
    });
    expect(stale.error).toBeTruthy();

    if (first.status !== "PUBLISHED") {
      const published = await superAdmin.rpc("publish_timetable_with_notifications", {
        p_entry_id: first.id,
        p_expected_version: first.version ?? 1,
      });
      expect(published.error).toBeNull();
    }

    if (second.status !== "PUBLISHED") {
      const conflict = await superAdmin.rpc("publish_timetable_with_notifications", {
        p_entry_id: second.id,
        p_expected_version: second.version ?? 1,
      });
      expect(conflict.error).toBeTruthy();
    }
  });

  it("weekly publish, cancel, reschedule, and replay stay atomic", async () => {
    const fixtures = await loadTestFixtures();
    const superAdmin = await signInIdentity("superAdmin");
    const student = await signInIdentity("studentA");
    const { data: institution } = await fixtures.admin.from("institutions").select("id").eq("short_name", "ISSM").single();
    const effectiveFrom = mondayOnOrAfter("2099-10-05");
    const cancelDate = effectiveFrom;
    const rescheduleDate = addDays(effectiveFrom, 7);

    const { data: existing } = await superAdmin
      .from("timetable_entries")
      .select("id, status, version")
      .eq("faculty_assignment_id", fixtures.assignmentA.id)
      .eq("schedule_type", "WEEKLY")
      .eq("room", "TEST_WEEKLY_8B")
      .maybeSingle();

    let entryId = existing?.id as string | undefined;
    let version = existing?.version ?? 1;
    if (!entryId) {
      const inserted = await superAdmin
        .from("timetable_entries")
        .insert({
          institution_id: institution?.id,
          faculty_assignment_id: fixtures.assignmentA.id,
          schedule_type: "WEEKLY",
          day_of_week: 1,
          effective_from: effectiveFrom,
          effective_to: "2099-12-28",
          start_time: "11:00",
          end_time: "11:50",
          room: "TEST_WEEKLY_8B",
          notes: "DEVELOPMENT TEST DATA ONLY",
          status: "DRAFT",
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

    const visible = await student.from("timetable_entries").select("id, status").eq("id", entryId!);
    expect((visible.data ?? [])[0]?.status).toBe("PUBLISHED");

    const cancelled = await superAdmin.rpc("cancel_timetable_occurrence_with_notifications", {
      p_entry_id: entryId,
      p_exception_date: cancelDate,
      p_reason: "PHASE_8B_CANCEL",
      p_expected_version: 1,
    });
    expect(cancelled.error).toBeNull();

    const replayCancel = await superAdmin.rpc("cancel_timetable_occurrence_with_notifications", {
      p_entry_id: entryId,
      p_exception_date: cancelDate,
      p_reason: "PHASE_8B_CANCEL",
      p_expected_version: 1,
    });
    expect(replayCancel.error).toBeNull();
    expect(replayCancel.data).toEqual(cancelled.data);

    const rescheduled = await superAdmin.rpc("reschedule_timetable_occurrence_with_notifications", {
      p_entry_id: entryId,
      p_exception_date: rescheduleDate,
      p_new_start: "14:00",
      p_new_end: "14:50",
      p_new_room: "TEST_WEEKLY_8B_R",
      p_reason: "PHASE_8B_RESCHEDULE",
      p_expected_version: 1,
    });
    expect(rescheduled.error).toBeNull();

    const { data: exceptions } = await superAdmin
      .from("timetable_exceptions")
      .select("exception_date, type")
      .eq("timetable_entry_id", entryId!);
    expect((exceptions ?? []).some((row) => row.exception_date === cancelDate && row.type === "CANCELLED")).toBe(true);
    expect((exceptions ?? []).some((row) => row.exception_date === rescheduleDate && row.type === "RESCHEDULED")).toBe(
      true,
    );
  });

  it("future published timetable exists for faculty assignment A", async () => {
    const fixtures = await loadTestFixtures();
    const { count } = await fixtures.admin
      .from("timetable_entries")
      .select("id", { count: "exact", head: true })
      .eq("faculty_assignment_id", fixtures.assignmentA.id)
      .eq("status", "PUBLISHED");
    expect(count ?? 0).toBeGreaterThan(0);
  });
});

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function mondayOnOrAfter(iso: string) {
  const date = new Date(`${iso}T00:00:00Z`);
  const utcDay = date.getUTCDay();
  const add = utcDay === 1 ? 0 : (8 - utcDay) % 7;
  date.setUTCDate(date.getUTCDate() + add);
  return date.toISOString().slice(0, 10);
}
