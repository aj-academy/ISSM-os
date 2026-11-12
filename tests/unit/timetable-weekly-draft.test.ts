import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateWeeklyDraftBatch, type WeeklyDraftChange } from "@/lib/timetable/weekly-draft";
import { assertCanManageTimetable } from "@/lib/academic/authz";

const sectionId = "11111111-1111-4111-8111-111111111111";
const facultyA = "22222222-2222-4222-8222-222222222222";
const facultyB = "33333333-3333-4333-8333-333333333333";
const assignmentA = "44444444-4444-4444-8444-444444444444";
const assignmentB = "55555555-5555-4555-8555-555555555555";

function change(overrides: Partial<WeeklyDraftChange> = {}): WeeklyDraftChange {
  return {
    clientKey: "1-09:00",
    facultyAssignmentId: assignmentA,
    dayOfWeek: 1,
    effectiveFrom: "2026-11-16",
    startTime: "09:00",
    endTime: "09:45",
    ...overrides,
  };
}

const assignments = [
  {
    id: assignmentA,
    sectionId,
    facultyProfileId: facultyA,
    subjectId: "subject-a",
    status: "ACTIVE" as const,
  },
  {
    id: assignmentB,
    sectionId,
    facultyProfileId: facultyB,
    subjectId: "subject-b",
    status: "ACTIVE" as const,
  },
];

describe("weekly timetable draft batch", () => {
  it("accepts several unsaved periods that do not overlap", () => {
    const issues = validateWeeklyDraftBatch({
      canManage: true,
      sectionId,
      changes: [change(), change({ clientKey: "2-09:00", dayOfWeek: 2, facultyAssignmentId: assignmentB })],
      assignments,
      existing: [],
    });
    expect(issues).toEqual([]);
  });

  it("rejects duplicate section periods and faculty clashes before save", () => {
    const duplicate = validateWeeklyDraftBatch({
      canManage: true,
      sectionId,
      changes: [change(), change({ clientKey: "1-09:00-b", facultyAssignmentId: assignmentB })],
      assignments,
      existing: [],
    });
    expect(duplicate.some((issue) => issue.code === "DUPLICATE")).toBe(true);

    const faculty = validateWeeklyDraftBatch({
      canManage: true,
      sectionId,
      changes: [change()],
      assignments,
      existing: [
        {
          id: "saved",
          facultyAssignmentId: "other",
          facultyProfileId: facultyA,
          sectionId: "other-section",
          scheduleType: "WEEKLY",
          dayOfWeek: 1,
          specificDate: null,
          effectiveFrom: "2026-11-01",
          effectiveTo: null,
          startTime: "09:00",
          endTime: "09:45",
          status: "DRAFT",
        },
      ],
    });
    expect(faculty.map((issue) => issue.code)).toContain("FACULTY");
  });

  it("does not replace a published period", () => {
    const issues = validateWeeklyDraftBatch({
      canManage: true,
      sectionId,
      changes: [change()],
      assignments,
      existing: [
        {
          id: "published",
          facultyAssignmentId: assignmentA,
          facultyProfileId: facultyA,
          sectionId,
          scheduleType: "WEEKLY",
          dayOfWeek: 1,
          specificDate: null,
          effectiveFrom: "2026-11-01",
          effectiveTo: null,
          startTime: "09:00",
          endTime: "09:45",
          status: "PUBLISHED",
        },
      ],
    });
    expect(issues.map((issue) => issue.code)).toContain("PUBLISHED");
  });

  it("rejects an assignment that is not active for the section", () => {
    const issues = validateWeeklyDraftBatch({
      canManage: true,
      sectionId,
      changes: [change({ facultyAssignmentId: "missing" })],
      assignments,
      existing: [],
    });
    expect(issues[0]?.code).toBe("ASSIGNMENT");
  });

  it("blocks faculty from managing the timetable", () => {
    expect(() => assertCanManageTimetable(["FACULTY"])).toThrow(/cannot change the timetable/i);
    const issues = validateWeeklyDraftBatch({
      canManage: false,
      sectionId,
      changes: [change()],
      assignments,
      existing: [],
    });
    expect(issues[0]?.code).toBe("PERMISSION");
  });

  it("saves the batch through one transactional function that rolls back on conflict", () => {
    const sql = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261112183000_timetable_draft_batch.sql"),
      "utf8",
    );
    const service = readFileSync(
      path.resolve(process.cwd(), "src/server/services/timetable/draft-batch.ts"),
      "utf8",
    );
    expect(sql).toContain("save_timetable_draft_batch");
    expect(sql).toContain("for update");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("is_academic_admin");
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toContain("TIMETABLE_PUBLISHED_PROTECTED");
    expect(sql).not.toMatch(/\bcommit\b/i);
    expect(sql.match(/insert into public\.timetable_entries/gi)?.length).toBe(1);
    expect(service).toContain('rpc("save_timetable_draft_batch"');
    expect(service).not.toContain("createTimetableDraft");
    expect(service).toContain("No periods were saved");
  });
});
