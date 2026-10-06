import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  attendanceTargetsForMarkAllPresent,
  defaultRoundCandidateSource,
  explicitFinalStudentIds,
  formatBulkSave,
  participatingAttendanceRows,
  recordBulkSave,
  recruitmentFunnelCounts,
  roundAvailability,
  roundClearsToNext,
  emptyBulkSave,
} from "@/lib/placement/hiring-flow";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20261006160000_placement_final_result_independent.sql");
const selection = read("supabase/migrations/20260918160000_placement_selection_stages.sql");
const offers = read("supabase/migrations/20260922140000_placement_offers.sql");
const attendanceUi = read("src/components/placement/attendance-workspace.tsx");
const journeyUi = read("src/components/placement/selection-stage-workspace.tsx");
const finalUi = read("src/components/placement/final-selection-workspace.tsx");

function fn(source: string, name: string) {
  const start = source.indexOf(`create or replace function public.${name}`);
  expect(start).toBeGreaterThan(-1);
  const next = source.indexOf("create or replace function public.", start + 10);
  return source.slice(start, next === -1 ? undefined : next);
}

describe("simplified placement hiring flow", () => {
  it("marks all present from participating students only", () => {
    const rows = [
      { student_id: "a", registration: "REGISTERED", attendance: "NONE" },
      { student_id: "b", registration: "REGISTERED", attendance: "ABSENT" },
      { student_id: "c", registration: "REGISTERED", attendance: "PRESENT" },
      { student_id: "d", registration: "NONE", attendance: "NONE" },
      { student_id: "e", registration: "NOT_INTERESTED", attendance: "NONE" },
    ];
    expect(participatingAttendanceRows(rows).map((row) => row.student_id)).toEqual(["a", "b", "c"]);
    expect(attendanceTargetsForMarkAllPresent(rows).map((row) => row.student_id)).toEqual(["a", "b"]);
    expect(attendanceUi).toContain("Mark All Present");
    expect(attendanceUi).toContain("summary");
    expect(attendanceUi).toContain("Not Marked");
  });

  it("starts round 1 from present and later rounds from previous cleared", () => {
    expect(defaultRoundCandidateSource(0)).toBe("PRESENT");
    expect(defaultRoundCandidateSource(1)).toBe("PREVIOUS_STAGE");
    expect(journeyUi).toContain("defaultRoundCandidateSource");
    expect(journeyUi).toContain("Mark All Cleared");
    const present = selection.slice(selection.indexOf("p_source = 'PRESENT'"), selection.indexOf("p_source = 'ASSESSMENT_QUALIFIED'"));
    expect(present).toContain("a.status = 'PRESENT'");
    expect(present).not.toContain("status = 'REGISTERED'");
    const previous = selection.slice(selection.indexOf("p_source = 'PREVIOUS_STAGE'"), selection.indexOf("p_source = 'COMPANY_SHORTLIST'"));
    expect(previous).toContain("d.decision = 'PROGRESSED'");
    expect(previous).not.toContain("NOT_PROGRESSED");
    expect(roundClearsToNext("PROGRESSED")).toBe(true);
    expect(roundClearsToNext("PENDING")).toBe(false);
    expect(roundClearsToNext(null)).toBe(false);
    expect(roundClearsToNext("NOT_PROGRESSED")).toBe(false);
    const availability = roundAvailability({
      presentCount: 77,
      stages: [
        { id: "r1", sequence: 1, status: "OPEN", entered: 0, cleared: 0 },
        { id: "r2", sequence: 2, status: "DRAFT", entered: 0, cleared: 0 },
      ],
    });
    expect(availability.r1).toEqual({ available: 77, entered: 0 });
    expect(availability.r2).toEqual({ available: 0, entered: 0 });
    const afterClear = roundAvailability({
      presentCount: 77,
      stages: [
        { id: "r1", sequence: 1, status: "OPEN", entered: 77, cleared: 70 },
        { id: "r2", sequence: 2, status: "OPEN", entered: 0, cleared: 0 },
      ],
    });
    expect(afterClear.r2.available).toBe(70);
    expect(journeyUi).toContain("Available");
    expect(journeyUi).toContain("Entered");
  });

  it("keeps final result independent of round completion", () => {
    expect(migration).toContain("alter column source_stage_id drop not null");
    expect(migration).toContain("alter column source_candidate_id drop not null");
    expect(migration).toContain("placement_final_selection_results_source_pair_check");
    expect(migration).not.toContain("drop table");
    expect(migration).not.toContain("delete from public.placement_final_selection_results");
    const upsert = fn(migration, "upsert_placement_final_selection_result");
    expect(upsert).toContain("placement_final_selection_assert_present_student");
    expect(upsert).not.toContain("resolve_terminal_stage");
    expect(upsert).not.toContain("CANDIDATE_NOT_PROGRESSED");
    expect(upsert).toContain("null, null, p_status");
    expect(upsert).toContain("placement_final_selection_write_required_audit");
    const create = fn(migration, "create_or_get_placement_final_selection");
    expect(create).not.toContain("resolve_terminal_stage");
    expect(create).not.toContain("PREP_GATE");
    const pool = fn(migration, "list_placement_final_selection_pool");
    expect(pool).toContain("a.status = 'PRESENT'");
    expect(pool).not.toContain("d.decision = 'PROGRESSED'");
    expect(pool).toContain("placement_student_identities");
    const transition = fn(migration, "transition_placement_final_selection");
    expect(transition).not.toContain("resolve_terminal_stage");
    expect(transition).not.toContain("INCOMPLETE_DISPOSITION");
    expect(transition).toContain("PLACEMENT_FINAL_SELECTION_EMPTY_POOL");
    expect(migration).not.toContain("upsert_placement_selection_decision");
    expect(migration).not.toContain("generate_placement_selection_candidates");
    expect(finalUi).toContain("Mark Selected");
    expect(finalUi).toContain("Mark Not Selected");
    expect(finalUi).toContain("explicitFinalStudentIds");
  });

  it("leaves unmarked students pending after an explicit selected mark", () => {
    const roster = ["s1", "s2", "s3"];
    expect(explicitFinalStudentIds(["s1"], roster)).toEqual(["s1"]);
    expect(explicitFinalStudentIds(["s1", "s9"], roster)).toEqual(["s1"]);
    const remainder = roster.filter((id) => !explicitFinalStudentIds(["s1"], roster).includes(id));
    expect(remainder).toEqual(["s2", "s3"]);
  });

  it("still requires an explicit selected result for offers", () => {
    expect(offers).toContain("v_result.status <> 'SELECTED'");
    expect(offers).toContain("PLACEMENT_OFFER_SOURCE_NOT_SELECTED");
    expect(migration).not.toContain("placement_offer_assert_selected_source");
    expect(migration).not.toContain("placement_assessments");
  });

  it("keeps journey identity and institution checks on the server", () => {
    const assertPresent = fn(migration, "placement_final_selection_assert_present_student");
    expect(assertPresent).toContain("resolve_placement_journey_identity");
    expect(assertPresent).toContain("a.institution_id = p_institution_id");
    expect(assertPresent).toContain("d.institution_id = p_institution_id");
    const upsert = fn(migration, "upsert_placement_final_selection_result");
    expect(upsert).toContain("placement_final_selection_require_operator()");
    expect(upsert).not.toContain("p_institution_id");
    expect(migration).not.toContain("insert into public.student_profiles");
    expect(migration).not.toContain("auth.users");
    const tally = recordBulkSave(recordBulkSave(emptyBulkSave(), true), false);
    expect(formatBulkSave(tally)).toBe("2 students processed, 1 saved, 1 failed");
    expect(
      recruitmentFunnelCounts({
        rows: [
          {
            registration: "REGISTERED",
            attendance: "PRESENT",
            final_selection: "SELECTED",
            offers: [{ status: "ACCEPTED", published_at: "2026-01-01", joining: { status: "JOINED" } }],
          },
          {
            registration: "NONE",
            attendance: "NONE",
            final_selection: "NONE",
            offers: [],
          },
        ],
        enteredStudentIds: ["only-entered"],
      }),
    ).toMatchObject({
      candidates: 2,
      participating: 1,
      present: 1,
      hiringJourney: 1,
      finalSelected: 1,
      offers: 1,
      accepted: 1,
      joined: 1,
    });
  });
});
