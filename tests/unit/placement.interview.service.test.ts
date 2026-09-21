import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/interviews.ts");
const migration = read("supabase/migrations/20260921120000_placement_interview_management.sql");
const nav = read("src/lib/placement/drive-workspace-nav.ts");

describe("placement interview service contracts", () => {
  it("requires a placement operator session before mutations", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanManagePlacementInterviews");
    expect(service).toContain("create_placement_interview_session");
    expect(service).toContain("schedule_placement_interview_appointment");
    expect(service).toContain("reschedule_placement_interview_appointment");
  });

  it("passes RPC params using p_ prefix and never trusts client actor ids", () => {
    expect(service).toContain("p_stage_id");
    expect(service).toContain("p_session_id");
    expect(service).toContain("p_student_id");
    expect(service).toContain("p_appointment_id");
    expect(service).toContain("p_expected_status");
    expect(service).toContain("p_next_status");
    expect(service).not.toContain("p_institution_id");
    expect(service).not.toContain("p_actor_user_id");
    expect(service).not.toContain("p_candidate_id");
  });

  it("converts civil times through the institution timezone contract", () => {
    expect(service).toContain("toInstitutionInstant");
    expect(service).toContain("getInstitutionTimezone");
  });

  it("exposes a student-safe schedule reader and no student write RPCs", () => {
    expect(service).toContain("listStudentOwnPlacementInterviewSchedule");
    expect(service).toContain("requireRole([\"STUDENT\"])");
    expect(service).toContain("assertCanViewOwnPlacementInterviewSchedule");
    expect(service).toContain("list_own_placement_interview_schedule");
    expect(service).not.toMatch(/requireRole\(\["STUDENT"\]\)[\s\S]*supabase\.rpc\("create_placement_interview/);
  });

  it("does not auto-write P7 decisions or publish results", () => {
    expect(service).not.toContain("upsert_placement_selection_decision");
    expect(service).not.toContain("transition_placement_selection_stage");
    expect(service).not.toContain("assertCanPublishPlacementSelectionResults");
    expect(migration).not.toContain("upsert_placement_selection_decision");
  });

  it("adds the Interviews workspace tab for Phase 8 staff UI", () => {
    expect(nav).toContain("selection-stages");
    expect(nav).toContain('key: "interviews"');
    expect(nav).toContain('label: "Interviews"');
  });

  it("loads staff appointment human identifiers via narrow RPC not student_profiles nest", () => {
    expect(service).toContain("list_placement_interview_appointment_identifiers");
    expect(service).not.toContain(
      "student_profiles!placement_interview_appointments_student_id_fkey",
    );
  });
});
