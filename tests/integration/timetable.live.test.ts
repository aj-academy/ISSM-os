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
});
