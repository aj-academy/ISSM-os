import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  attendanceTargetsForMarkAllPresent,
  defaultRoundCandidateSource,
  eligibleHiringStudentIds,
  explicitFinalStudentIds,
  finalResultAllowsOffer,
  finalResultSyncForStageDecision,
  presentHiringStudents,
  staffFinalResult,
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
    expect(journeyUi).toContain("Add Stage");
    expect(journeyUi).not.toContain("Add Round");
    expect(journeyUi).toContain('name="stageType" value="OTHER"');
    expect(journeyUi).not.toContain("Stage type");
    expect(journeyUi).not.toContain("Company tests");
    const nav = read("src/lib/placement/drive-workspace-nav.ts");
    expect(nav).toContain('label: "Stages"');
    expect(nav).toContain('label: "Final Result"');
    expect(nav).not.toContain('label: "Rounds"');
    expect(nav).not.toContain('label: "Company tests"');
    expect(read("src/server/services/placement/assessments.ts")).toContain("placement_assessments");
    const rows = [
      { studentId: "a", attendance: "PRESENT" },
      { studentId: "b", attendance: "PRESENT" },
      { studentId: "c", attendance: "ABSENT" },
    ];
    expect(presentHiringStudents(rows).map((row) => row.studentId)).toEqual(["a", "b"]);
    expect(
      eligibleHiringStudentIds({
        stageIndex: 0,
        presentStudentIds: ["a", "b"],
        previousDecisions: [],
      }),
    ).toEqual(["a", "b"]);
    expect(
      eligibleHiringStudentIds({
        stageIndex: 1,
        presentStudentIds: ["a", "b"],
        previousDecisions: [
          { studentId: "a", decision: "PROGRESSED" },
          { studentId: "b", decision: "NOT_PROGRESSED" },
          { studentId: "c", decision: "PROGRESSED" },
        ],
      }),
    ).toEqual(["a"]);
    const page = read("src/app/(protected)/placements/drives/[driveId]/selection-stages/page.tsx");
    expect(page).toContain('row.attendance === "PRESENT"');
    expect(page).toContain("loadPlacementJourneyStudentDisplays");
    expect(finalUi).toContain("No stages are configured. Final result can still be recorded.");
    expect(finalUi).not.toContain("Initialize Final Selection");
    expect(finalUi).not.toContain("Final Selection is not initialized");
    expect(finalUi).toContain("Pending students stay pending");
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
    expect(finalUi).toContain("Mark Cleared");
    expect(finalUi).toContain("Mark Not Cleared");
    expect(finalUi).toContain('markFinal("SELECTED")');
    expect(finalUi).toContain('markFinal("NOT_SELECTED")');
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
    expect(finalResultAllowsOffer("SELECTED")).toBe(true);
    expect(finalResultAllowsOffer(null)).toBe(false);
    expect(finalResultAllowsOffer("NOT_SELECTED")).toBe(false);
    expect(staffFinalResult("SELECTED")).toBe("Cleared");
    expect(staffFinalResult("NOT_SELECTED")).toBe("Not Cleared");
    expect(staffFinalResult(null)).toBe("Pending");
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

  it("clears final result only when the last configured stage is cleared", () => {
    const stages = [
      { id: "aptitude", sequenceNo: 1, status: "OPEN" },
      { id: "technical", sequenceNo: 2, status: "OPEN" },
      { id: "hr", sequenceNo: 3, status: "OPEN" },
    ];
    expect(
      finalResultSyncForStageDecision({
        stageId: "aptitude",
        nextDecision: "PROGRESSED",
        stages,
      }),
    ).toBe("none");
    expect(
      finalResultSyncForStageDecision({
        stageId: "technical",
        nextDecision: "NOT_PROGRESSED",
        stages,
      }),
    ).toBe("none");
    expect(
      finalResultSyncForStageDecision({
        stageId: "technical",
        nextDecision: "PENDING",
        stages,
      }),
    ).toBe("none");
    expect(
      finalResultSyncForStageDecision({
        stageId: "hr",
        nextDecision: "PROGRESSED",
        stages,
      }),
    ).toBe("set-cleared");
    expect(
      finalResultSyncForStageDecision({
        stageId: "hr",
        nextDecision: "NOT_PROGRESSED",
        stages,
      }),
    ).toBe("revert-auto-cleared");
    expect(
      finalResultSyncForStageDecision({
        stageId: "hr",
        nextDecision: "PENDING",
        stages,
      }),
    ).toBe("revert-auto-cleared");
    expect(
      finalResultSyncForStageDecision({
        stageId: "hr",
        nextDecision: "PROGRESSED",
        stages: [],
      }),
    ).toBe("none");
    const decisionService = read("src/server/services/placement/selection-stages.ts");
    const finalService = read("src/server/services/placement/final-selection.ts");
    expect(decisionService).toContain("syncFinalResultForStageDecision");
    expect(finalService).toContain('status: "SELECTED"');
    expect(finalService).toContain("AUTO_FINAL_CLEAR_REMARK");
    const sync = finalService.slice(
      finalService.indexOf("export async function syncAutoFinalClear"),
      finalService.indexOf("export async function deletePlacementFinalSelectionResult"),
    );
    expect(sync).not.toContain("NOT_SELECTED");
    expect(finalService).toContain('existing?.status === "SELECTED"');
    expect(read("src/app/(protected)/placements/drives/[driveId]/final-selection/page.tsx")).toContain(
      "createOrGetPlacementFinalSelection",
    );
    expect(read("src/types/placement.ts")).toContain('SELECTED: "Cleared"');
    expect(journeyUi).toContain("staffFinalResult");
  });
});
