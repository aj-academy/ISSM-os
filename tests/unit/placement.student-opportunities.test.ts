import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { consolidatedDriveRosterRow, visibleDriveRosterRow } from "@/lib/placement/drive-student-journey";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement student opportunities", () => {
  const sql = read("supabase/migrations/20261001143000_placement_student_opportunities.sql");
  const applied = read("supabase/migrations/20261001120000_placement_candidate_pool.sql");
  const service = read("src/server/services/placement/registrations.ts");
  const card = read("src/components/placement/student-my-drives-workspace.tsx");
  const pool = read("src/server/services/placement/candidate-pool.ts");
  const roster = read("src/app/(protected)/placements/drives/[driveId]/registrations/page.tsx");
  const reports = read("src/lib/placement/reports-aggregate.ts");
  const interview = read("supabase/migrations/20260921120000_placement_interview_management.sql");
  const feedback = interview.slice(
    interview.indexOf("function public.upsert_placement_interview_feedback"),
    interview.indexOf("function public.list_own_placement_interview_schedule"),
  );

  it("lists a current eligible snapshot or the caller's own inclusion", () => {
    expect(sql).toContain("placement_eligibility_snapshots");
    expect(sql).toContain("s.eligible = true");
    expect(sql).toContain("s.rule_version = g.rule_version");
    expect(sql).toContain("placement_candidate_inclusions");
    expect(sql).toContain("i.student_id = v_student");
    expect(sql).toContain("d.status = 'OPEN'");
    expect(sql).toContain("d.institution_id = v_inst");
    expect(sql).toContain("sp.status = 'ACTIVE'");
  });

  it("does not list another student's inclusion or cross an institution", () => {
    expect(sql).not.toMatch(/from public\.placement_candidate_inclusions[\s\S]*where[\s\S]*i\.student_id <>/);
    const inclusion = sql.slice(sql.indexOf("from public.placement_candidate_inclusions"));
    expect(inclusion).toContain("i.student_id = v_student");
    expect(inclusion).toContain("i.institution_id = v_inst");
    expect(sql).toContain("sp.user_id = auth.uid()");
  });

  it("returns the company display name and hides private company fields", () => {
    expect(sql).toContain("'company_name', c.company_name");
    expect(sql).toContain("'job_role', d.job_role");
    expect(sql).toContain("'job_location', d.job_location");
    expect(sql).toContain("'work_mode', d.work_mode");
    expect(sql).toContain("'drive_start_at', d.drive_start_at");
    expect(sql).not.toContain("contact_person");
    expect(sql).not.toContain("internal_notes");
    expect(sql).not.toContain("create policy");
    expect(sql).not.toContain("grant select");
  });

  it("does not write eligibility, inclusions, or registrations", () => {
    expect(sql.toLowerCase()).not.toContain("insert into");
    expect(sql.toLowerCase()).not.toContain("update public.placement_eligibility");
    expect(sql.toLowerCase()).not.toContain("update public.placement_registrations");
    expect(applied).toContain("include_placement_candidate");
    const includeFn = applied.slice(
      applied.indexOf("function public.include_placement_candidate"),
      applied.indexOf("function public.add_placement_drive_participant"),
    );
    expect(includeFn).not.toContain("placement_registrations");
    expect(includeFn).not.toContain("placement_eligibility_snapshots");
  });

  it("keeps P12 eligible counts on criteria snapshots only", () => {
    const eligible = reports.slice(
      reports.indexOf("function eligibleStudentsByDrive"),
      reports.indexOf("function participationCount"),
    );
    expect(eligible).toContain("eligibilitySnapshots");
    expect(eligible).not.toContain("placement_candidate_inclusions");
    expect(reports).not.toContain("placement_candidate_inclusions");
  });

  it("reads opportunities through the student-safe function", () => {
    expect(service).toContain('rpc("list_own_placement_opportunities")');
    expect(service).not.toContain("placement_candidate_inclusions");
    expect(card).toContain("company_name");
    expect(card).toContain("row.job_role");
    expect(card).toContain('label: "Location"');
    expect(card).toContain('label: "Drive date"');
    expect(card).not.toContain("contact_person");
    expect(card).not.toContain("Internal notes");
  });

  it("shows the not-interested block without a raw database error", () => {
    expect(pool).toContain("Cannot add student\\nStudent marked Not Interested.");
    expect(pool).toContain("PLACEMENT_PARTICIPANT_NOT_INTERESTED");
  });

  it("fills a blank roster name from the candidate pool", () => {
    expect(roster).toContain("existing.full_name = student.full_name");
    expect(roster).toContain("existing.register_number = student.register_number");
    expect(roster).not.toContain('.from("student_profiles")');
  });

  it("hides evaluated non-candidates who are not in the pool", () => {
    const blank = {
      student_id: "outside",
      eligibility: "NOT_ELIGIBLE",
      registration: "NONE",
      attendance: "NONE",
      final_selection: "NONE",
      offers: [],
    } as unknown as PlacementStudentJourneyRow;
    const known = {
      ...blank,
      student_id: "manual",
    } as PlacementStudentJourneyRow;
    expect(visibleDriveRosterRow(blank, new Set(["manual"]))).toBe(false);
    expect(visibleDriveRosterRow(known, new Set(["manual"]))).toBe(true);
    expect(consolidatedDriveRosterRow(blank, new Set(["manual"]))).toBe(false);
    expect(consolidatedDriveRosterRow(known, new Set(["manual"]))).toBe(true);
    expect(roster).toContain("consolidatedDriveRosterRow");
  });

  it("keeps an interview recommendation off the round decision", () => {
    expect(feedback).toContain("recommendation = v_recommendation");
    expect(feedback).not.toContain("placement_selection_decisions");
  });
});
