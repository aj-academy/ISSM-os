import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectiveOccurrences } from "@/lib/timetable/resolve";
import { validateWeeklyDraftBatch } from "@/lib/timetable/weekly-draft";
import { isMissingDraftBatchRpcError } from "@/server/services/timetable/draft-batch";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

vi.mock("server-only", () => ({}));

const academicState = vi.hoisted(() => ({
  institutionId: "inst-1",
  campusId: "camp-1",
}));

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/authz/academic-access", () => ({
  requireMappingManager: async () => ({
    roles: ["MODULE_ADMIN"],
    user: { id: "admin-1", institution_id: academicState.institutionId },
  }),
}));

vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId: async () => academicState.campusId,
}));

vi.mock("@/server/services/academic-mapping/faculty-selector", () => ({
  listFacultyMappingOptions: async () => [
    { facultyProfileId: "fac-1", employeeId: "EMP01", fullName: "Dr. Rao" },
  ],
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    from: (table: string) => {
      const resultByTable: Record<string, unknown[]> = {
        programmes: [{ id: "prog-1", name: "MBA", code: "MBA" }],
        academic_years: [{ id: "ay-1", name: "2026-27", code: "AY26" }],
        batches: [
          {
            id: "batch-1",
            name: "MBA 2026-28",
            programme_id: "prog-1",
            academic_year_id: "ay-1",
            campus_id: "camp-1",
          },
        ],
        semesters: [{ id: "sem-1", name: "Semester 1", programme_id: "prog-1", sequence_no: 1 }],
        sections: [
          {
            id: "sec-1",
            name: "Section A",
            batch_id: "batch-1",
            semester_id: "sem-1",
            campus_id: "camp-1",
          },
          {
            id: "sec-unmapped",
            name: "Section B (New)",
            batch_id: "batch-1",
            semester_id: "sem-1",
            campus_id: "camp-1",
          },
        ],
        subjects: [
          {
            id: "sub-1",
            name: "Managerial Economics",
            code: "MBA101",
            programme_id: "prog-1",
            semester_id: "sem-1",
          },
        ],
        specializations: [],
      };
      const rows = resultByTable[table] ?? [];
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: async () => ({ data: rows, error: null }),
      };
      return chain;
    },
  }),
}));

import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";

describe("Timetable allocation reliability", () => {
  it("attaches programmeId to every section option so sections without assignments remain selectable", async () => {
    const options = await listAcademicSelectOptions();
    expect(options.sections).toHaveLength(2);
    expect(options.sections).toEqual([
      {
        id: "sec-1",
        label: "Section A",
        batchId: "batch-1",
        semesterId: "sem-1",
        academicYearId: "ay-1",
        programmeId: "prog-1",
      },
      {
        id: "sec-unmapped",
        label: "Section B (New)",
        batchId: "batch-1",
        semesterId: "sem-1",
        academicYearId: "ay-1",
        programmeId: "prog-1",
      },
    ]);
  });

  it("loads full scope assignments in manager workspace so sibling section selection works seamlessly", () => {
    const loader = read("src/server/services/timetable/load-manager-workspace.ts");
    const manager = read("src/components/timetable/manager-workspace.tsx");
    expect(loader).toContain("options.allAssignments");
    expect(manager).toContain("assignments.filter((row) => row.sectionId === appliedSectionId)");
  });

  it("uses explicit per-period accessible slot buttons without clientY coordinate fragility", () => {
    const grid = read("src/components/timetable/week-calendar-grid.tsx");
    expect(grid).not.toContain("getBoundingClientRect");
    expect(grid).not.toContain("slotStartFromOffset");
    expect(grid).toContain('data-timetable-slot="empty"');
    expect(grid).toContain("data-slot-editable");
    expect(grid).toContain("onSlotBlocked");
    expect(grid).toContain('data-timetable-class="true"');
    expect(grid).toContain("event.stopPropagation()");
  });

  it("queues clicks during section loading and shows explicit guidance when filters or staff-only context disallow allocation", () => {
    const manager = read("src/components/timetable/manager-workspace.tsx");
    const dialog = read("src/components/timetable/timetable-slot-assign-dialog.tsx");
    expect(manager).toContain("sectionTransitioning");
    expect(manager).toContain("queuedSlotPrefill");
    expect(manager).toContain("data-timetable-loading");
    expect(manager).toContain("data-timetable-guidance");
    expect(manager).toContain("Staff-only view cannot allot new classes");
    expect(dialog).toContain("formatDisplayDate(date)");
  });

  it("prevents faculty double-booking, section overlap, and unauthorized allocation", () => {
    const baseAssignment = {
      id: "asgn-1",
      sectionId: "sec-1",
      facultyProfileId: "fac-1",
      subjectId: "sub-1",
      status: "ACTIVE" as const,
    };
    const otherSectionSameFaculty = {
      id: "asgn-2",
      sectionId: "sec-2",
      facultyProfileId: "fac-1",
      subjectId: "sub-1",
      status: "ACTIVE" as const,
    };

    const unauth = validateWeeklyDraftBatch({
      canManage: false,
      sectionId: "sec-1",
      changes: [
        {
          clientKey: "c1",
          facultyAssignmentId: "asgn-1",
          dayOfWeek: 4,
          effectiveFrom: "2026-12-03",
          startTime: "09:30",
          endTime: "10:15",
        },
      ],
      assignments: [baseAssignment],
      existing: [],
    });
    expect(unauth[0]?.code).toBe("PERMISSION");

    const sectionOverlap = validateWeeklyDraftBatch({
      canManage: true,
      sectionId: "sec-1",
      changes: [
        {
          clientKey: "c2",
          facultyAssignmentId: "asgn-1",
          dayOfWeek: 4,
          effectiveFrom: "2026-12-03",
          startTime: "09:30",
          endTime: "10:15",
        },
      ],
      assignments: [baseAssignment],
      existing: [
        {
          id: "entry-1",
          facultyAssignmentId: "asgn-1",
          facultyProfileId: "fac-2",
          sectionId: "sec-1",
          scheduleType: "WEEKLY",
          dayOfWeek: 4,
          specificDate: null,
          effectiveFrom: "2026-12-01",
          effectiveTo: null,
          startTime: "09:30:00",
          endTime: "10:15:00",
          status: "DRAFT",
        },
      ],
    });
    expect(sectionOverlap.some((i) => i.code === "SECTION")).toBe(true);

    const facultyDoubleBookDraft = validateWeeklyDraftBatch({
      canManage: true,
      sectionId: "sec-1",
      changes: [
        {
          clientKey: "c3",
          facultyAssignmentId: "asgn-1",
          dayOfWeek: 4,
          effectiveFrom: "2026-12-03",
          startTime: "11:00",
          endTime: "11:45",
        },
      ],
      assignments: [baseAssignment, otherSectionSameFaculty],
      existing: [
        {
          id: "entry-2",
          facultyAssignmentId: "asgn-2",
          facultyProfileId: "fac-1",
          sectionId: "sec-2",
          scheduleType: "WEEKLY",
          dayOfWeek: 4,
          specificDate: null,
          effectiveFrom: "2026-12-01",
          effectiveTo: null,
          startTime: "11:00:00",
          endTime: "11:45:00",
          status: "DRAFT",
        },
      ],
    });
    expect(facultyDoubleBookDraft.some((i) => i.code === "FACULTY")).toBe(true);

    const facultyDoubleBookPublished = validateWeeklyDraftBatch({
      canManage: true,
      sectionId: "sec-1",
      changes: [
        {
          clientKey: "c4",
          facultyAssignmentId: "asgn-1",
          dayOfWeek: 4,
          effectiveFrom: "2026-12-03",
          startTime: "11:00",
          endTime: "11:45",
        },
      ],
      assignments: [baseAssignment, otherSectionSameFaculty],
      existing: [
        {
          id: "entry-3",
          facultyAssignmentId: "asgn-2",
          facultyProfileId: "fac-1",
          sectionId: "sec-2",
          scheduleType: "WEEKLY",
          dayOfWeek: 4,
          specificDate: null,
          effectiveFrom: "2026-12-01",
          effectiveTo: null,
          startTime: "11:00:00",
          endTime: "11:45:00",
          status: "PUBLISHED",
        },
      ],
    });
    expect(facultyDoubleBookPublished.some((i) => i.code === "PUBLISHED")).toBe(true);
    expect(facultyDoubleBookPublished[0]?.message).toContain("faculty member");
  });

  it("uses atomic save_timetable_draft_batch RPC exclusively, refuses unprotected fallback writes, and enforces strict missing-RPC detection", () => {
    const src = read("src/server/services/timetable/draft-batch.ts");
    expect(src).toContain('supabase.rpc("save_timetable_draft_batch"');
    expect(src).toContain("isMissingDraftBatchRpcError(error)");
    expect(src).toContain("Timetable concurrency protection (save_timetable_draft_batch) is not installed on this database yet. No periods were saved.");
    expect(src).not.toContain('message.includes("save_timetable_draft_batch")');
    expect(src).not.toContain(".insert(rows)");
    expect(src).not.toContain("createTimetableDraft");
    expect(src).not.toMatch(/service[-_]role|admin[-_]client/i);

    const atomic = read("src/lib/timetable/atomic.ts");
    expect(atomic).toContain("TIMETABLE_PUBLISHED_PROTECTED");
    const entries = read("src/server/services/timetable/entries.ts");
    expect(entries).toContain("assertTimetableDbWriteError");
    expect(entries).toContain('error.code === "23P01"');
    const manager = read("src/components/timetable/manager-workspace.tsx");
    expect(manager).toContain("assignInFlightRef");

    expect(isMissingDraftBatchRpcError({ code: "PGRST202", message: "" })).toBe(true);
    expect(
      isMissingDraftBatchRpcError({
        code: "PGRST202",
        message: "Could not find the function public.save_timetable_draft_batch(p_changes, p_section_id) in the schema cache",
      }),
    ).toBe(true);
    expect(
      isMissingDraftBatchRpcError({
        code: "42883",
        message: "function public.save_timetable_draft_batch(uuid, jsonb) does not exist",
      }),
    ).toBe(true);
    expect(
      isMissingDraftBatchRpcError({
        code: null,
        message: "Could not find the function public.save_timetable_draft_batch(uuid, jsonb) in the schema cache",
      }),
    ).toBe(true);

    // Must NOT misclassify conflict/permission/timeout errors that merely mention save_timetable_draft_batch.
    expect(
      isMissingDraftBatchRpcError({
        code: "P0001",
        message: "save_timetable_draft_batch failed: TIMETABLE_SLOT_CONFLICT",
      }),
    ).toBe(false);
    expect(
      isMissingDraftBatchRpcError({
        code: "42501",
        message: "permission denied for function save_timetable_draft_batch",
      }),
    ).toBe(false);
    expect(
      isMissingDraftBatchRpcError({
        code: "57014",
        message: "canceling statement in save_timetable_draft_batch due to statement timeout",
      }),
    ).toBe(false);
    expect(
      isMissingDraftBatchRpcError({
        code: "23505",
        message: "duplicate key violation inside save_timetable_draft_batch",
      }),
    ).toBe(false);
    expect(
      isMissingDraftBatchRpcError({
        code: "PGRST202",
        message: "Could not find the function public.unrelated_rpc() in the schema cache",
      }),
    ).toBe(false);
  });

  it("enforces database-level advisory locks, REAL/TEST scope compatibility, and conflict triggers across all timetable write paths", () => {
    const sql = read("supabase/migrations/20261204120000_timetable_concurrency_and_scope_hardening.sql");
    expect(sql).toContain("timetable_scopes_compatible");
    expect(sql).toContain("timetable_acquire_conflict_locks");
    expect(sql).toContain("timetable_entries_schedule_overlaps");
    expect(sql).toContain("timetable_core_publish_conflict");
    expect(sql).toContain("zz_timetable_entries_conflict_guard");
    expect(sql).toContain("zz_timetable_exceptions_conflict_guard");
    expect(sql).toContain("zz_faculty_assignments_timetable_conflict_guard");
    expect(sql).toContain("save_timetable_draft_batch");
    expect(sql).toContain("operational_scope_visible");
    expect(sql).toContain("academic_enrolment_section_campus_visible");
    expect(sql).toContain("coordinator_has_scope");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("for update");
    expect(sql).toContain("TIMETABLE_PUBLISHED_PROTECTED");
    expect(sql).toContain("TIMETABLE_SLOT_CONFLICT");
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toContain("revoke all on function public.save_timetable_draft_batch(uuid, jsonb) from public, anon;");
    expect(sql).not.toMatch(/^\s*commit\s*;/im);
    expect(sql).not.toMatch(/grant\s+delete\s+on\s+table\s+public\.timetable_entries/i);
  });

  it("renders DRAFT and PUBLISHED entries for manager/faculty when includeStatuses allows them, while defaulting to PUBLISHED-only", () => {
    const entries = [
      {
        id: "draft-1",
        facultyAssignmentId: "asgn-1",
        facultyProfileId: "fac-1",
        sectionId: "sec-1",
        scheduleType: "WEEKLY" as const,
        dayOfWeek: 4 as const,
        specificDate: null,
        effectiveFrom: "2026-12-01",
        effectiveTo: null,
        startTime: "08:15",
        endTime: "09:00",
        room: null,
        status: "DRAFT" as const,
      },
      {
        id: "pub-1",
        facultyAssignmentId: "asgn-1",
        facultyProfileId: "fac-1",
        sectionId: "sec-1",
        scheduleType: "WEEKLY" as const,
        dayOfWeek: 4 as const,
        specificDate: null,
        effectiveFrom: "2026-12-01",
        effectiveTo: null,
        startTime: "09:00",
        endTime: "09:45",
        room: null,
        status: "PUBLISHED" as const,
      },
      {
        id: "arch-1",
        facultyAssignmentId: "asgn-1",
        facultyProfileId: "fac-1",
        sectionId: "sec-1",
        scheduleType: "WEEKLY" as const,
        dayOfWeek: 4 as const,
        specificDate: null,
        effectiveFrom: "2026-12-01",
        effectiveTo: null,
        startTime: "10:30",
        endTime: "11:15",
        room: null,
        status: "ARCHIVED" as const,
      },
    ];
    const studentDefault = resolveEffectiveOccurrences({
      entries,
      exceptions: [],
      dates: ["2026-12-03"],
      labels: new Map(),
    });
    expect(studentDefault.map((o) => o.entryId)).toEqual(["pub-1"]);

    const managerAndFaculty = resolveEffectiveOccurrences({
      entries,
      exceptions: [],
      dates: ["2026-12-03"],
      labels: new Map(),
      includeStatuses: ["DRAFT", "PUBLISHED"],
    });
    expect(managerAndFaculty.map((o) => o.entryId)).toEqual(["draft-1", "pub-1"]);
  });
});
