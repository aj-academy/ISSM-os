import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement candidate pool", () => {
  const sql = read("supabase/migrations/20261001120000_placement_candidate_pool.sql");
  const service = read("src/server/services/placement/candidate-pool.ts");
  const picker = read("src/components/placement/candidate-picker.tsx");

  it("keeps manual inclusion separate from participation", () => {
    expect(sql).toContain("create table public.placement_candidate_inclusions");
    expect(sql).toContain("include_placement_candidate");
    expect(sql).toContain("list_placement_candidate_pool");
    expect(sql).toContain("union");
    expect(sql).not.toMatch(/insert into public\.placement_registrations[\s\S]*include_placement_candidate/);
    const includeFn = sql.slice(
      sql.indexOf("function public.include_placement_candidate"),
      sql.indexOf("function public.add_placement_drive_participant"),
    );
    expect(includeFn).not.toContain("placement_registrations");
  });

  it("does not overwrite Not Interested and requires a candidate", () => {
    expect(sql).toContain("PLACEMENT_PARTICIPANT_NOT_INTERESTED");
    expect(sql).toContain("PLACEMENT_PARTICIPANT_NOT_CANDIDATE");
    expect(sql).toContain("PLACEMENT_PARTICIPANT_DUPLICATE");
    expect(service).toContain("Student marked Not Interested.");
  });

  it("projects student history without private company fields", () => {
    const cards = sql.slice(sql.indexOf("function public.list_own_placement_drive_cards"));
    expect(cards).toContain("company_name");
    expect(cards).not.toContain("internal_notes");
    expect(cards).not.toContain("contact_person");
    expect(cards).toContain("r.student_id = v_student");
  });

  it("shows the three entry methods without merging pool and participation", () => {
    const workspace = read("src/components/placement/eligibility-workspace.tsx");
    const table = read("src/components/placement/candidate-pool-table.tsx");
    const attendance = read("src/components/placement/attendance-workspace.tsx");
    expect(workspace).toContain("Student Entry");
    expect(workspace).toContain("Qualification Based");
    expect(workspace).toContain("Set Criteria");
    expect(workspace).toContain("Manual Selection");
    expect(workspace).toContain("Select Students");
    expect(workspace).toContain("Open to Students");
    expect(workspace).toContain("updatePlacementDriveAudienceAction");
    expect(workspace).toContain('mode="pool"');
    expect(table).toContain("Eligible");
    expect(table).toContain("Manual");
    expect(table).toContain("No students added yet.");
    expect(table).not.toContain("placement_registrations");
    expect(attendance).toContain("Attendance available when the drive reaches the required stage.");
  });

  it("uses the same registration truth for staff and students", () => {
    expect(sql).toContain("add_placement_drive_participant");
    expect(sql).toContain("'REGISTERED'");
    expect(picker).toContain('mode === "pool"');
    expect(picker).toContain("Add to Candidate Pool");
    expect(picker).toContain("Add Students");
  });
});
