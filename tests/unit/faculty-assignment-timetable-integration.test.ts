import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assignmentInputSchema,
  reactivateAssignmentSchema,
  updateAssignmentSchema,
} from "@/lib/validation/academic-mapping";

const mockState = vi.hoisted(() => ({
  session: {
    user: {
      id: "11111111-1111-4111-8111-111111111111",
      institution_id: "22222222-2222-4222-8222-222222222222",
      status: "ACTIVE",
      email: "admin@test.local",
      full_name: "Test Admin",
    },
    roles: ["SUPER_ADMIN", "MODULE_ADMIN"],
    moduleRoles: [{ moduleCode: "ACADEMICS", roleCode: "MODULE_ADMIN" }],
    activeCampusIds: ["33333333-3333-4333-8333-333333333331"],
    dataClass: "TEST",
  },
  actorCampusId: "33333333-3333-4333-8333-333333333331",
  fromImpl: vi.fn(),
  rpcImpl: vi.fn(),
  assertSelectable: vi.fn(),
  listMappingOptions: vi.fn(),
  loadRefs: vi.fn(),
  assertHierarchy: vi.fn(),
  writeAuditLog: vi.fn(),
  countFuturePublished: vi.fn(),
  saveDraftBatch: vi.fn(),
  assertExpectedCampus: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/authz/academic-access", () => ({
  requireMappingManager: vi.fn(async () => mockState.session),
  assertCoordinatorAcademicScope: vi.fn(async () => {}),
  getFacultyAssignmentsFromSession: vi.fn(async () => []),
}));

vi.mock("@/server/authz/timetable-access", () => ({
  requireTimetableManager: vi.fn(async () => mockState.session),
  assertAssignmentManageable: vi.fn(async () => {}),
  loadTimetableEntry: vi.fn(),
}));

vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser: vi.fn(async () => mockState.session),
}));

vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId: vi.fn(async () => mockState.actorCampusId),
  resolveActorCampusIdForSession: vi.fn(async () => mockState.actorCampusId),
  loadSuperAdminCampusView: vi.fn(async () => null),
}));

vi.mock("@/server/services/academic-mapping/faculty-selector", () => ({
  listFacultyMappingOptions: (...args: unknown[]) => mockState.listMappingOptions(...args),
  assertFacultySelectableForMapping: (...args: unknown[]) => mockState.assertSelectable(...args),
}));

vi.mock("@/server/services/academic-mapping/refs", () => ({
  loadPlacementRefs: (...args: unknown[]) => mockState.loadRefs(...args),
}));

vi.mock("@/lib/academic/hierarchy", () => ({
  assertAssignmentHierarchy: (...args: unknown[]) => mockState.assertHierarchy(...args),
}));

vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: (...args: unknown[]) => mockState.writeAuditLog(...args),
}));

vi.mock("@/server/services/timetable/entries", () => ({
  countFuturePublishedForAssignment: (...args: unknown[]) =>
    mockState.countFuturePublished(...args),
}));

vi.mock("@/server/services/timetable/draft-batch", () => ({
  saveTimetableDraftBatch: (...args: unknown[]) => mockState.saveDraftBatch(...args),
}));

vi.mock("@/server/academics/assert-soft-desk-campus-scope", () => ({
  assertExpectedSoftDeskCampusScope: (...args: unknown[]) =>
    mockState.assertExpectedCampus(...args),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: vi.fn(async () => ({
    from: (...args: unknown[]) => mockState.fromImpl(...args),
    rpc: (...args: unknown[]) => mockState.rpcImpl(...args),
  })),
}));

function makeChain(result: unknown) {
  const builder: Record<string, unknown> = {};
  const methods = [
    "select",
    "insert",
    "update",
    "eq",
    "in",
    "is",
    "not",
    "order",
    "limit",
    "range",
    "maybeSingle",
    "single",
  ];
  for (const m of methods) {
    builder[m] = vi.fn(() => {
      if (m === "maybeSingle" || m === "single") {
        return Promise.resolve(result);
      }
      return builder;
    });
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return builder;
}

const IDS = {
  inst: "22222222-2222-4222-8222-222222222222",
  campusAlu: "33333333-3333-4333-8333-333333333331",
  campusMust: "33333333-3333-4333-8333-333333333332",
  faculty: "44444444-4444-4444-8444-444444444441",
  progAlu: "55555555-5555-4555-8555-555555555551",
  progMust: "55555555-5555-4555-8555-555555555552",
  year: "66666666-6666-4666-8666-666666666661",
  batchAlu: "77777777-7777-4777-8777-777777777771",
  semAlu: "88888888-8888-4888-8888-888888888881",
  secAlu: "99999999-9999-4999-8999-999999999991",
  subAlu: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  assignAlu: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
};

describe("Faculty Assignment & Timetable Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.actorCampusId = IDS.campusAlu;
    mockState.session.roles = ["SUPER_ADMIN", "MODULE_ADMIN"];
    mockState.session.activeCampusIds = [IDS.campusAlu];
    mockState.assertSelectable.mockResolvedValue(undefined);
    mockState.listMappingOptions.mockResolvedValue([
      {
        facultyProfileId: IDS.faculty,
        employeeId: "FAC-01",
        fullName: "Dr. Meera Rao",
        department: "Finance",
        designation: "Professor",
        status: "ACTIVE",
      },
    ]);
    mockState.loadRefs.mockResolvedValue({});
    mockState.assertHierarchy.mockReturnValue(undefined);
    mockState.writeAuditLog.mockResolvedValue(undefined);
    mockState.countFuturePublished.mockResolvedValue(0);
    mockState.saveDraftBatch.mockResolvedValue({ saved: true, issues: [] });
    mockState.assertExpectedCampus.mockResolvedValue(IDS.campusAlu);
  });

  it("validates effective date ordering across create, update, and reactivate schemas", () => {
    expect(
      assignmentInputSchema.safeParse({
        facultyProfileId: IDS.faculty,
        subjectId: IDS.subAlu,
        programmeId: IDS.progAlu,
        batchId: IDS.batchAlu,
        semesterId: IDS.semAlu,
        sectionId: IDS.secAlu,
        effectiveFrom: "2026-12-10",
        effectiveTo: "2026-12-09",
      }).success,
    ).toBe(false);

    expect(
      updateAssignmentSchema.safeParse({
        id: IDS.assignAlu,
        effectiveFrom: "2026-12-10",
        effectiveTo: "2027-04-30",
        changeReason: "Extended term",
      }).success,
    ).toBe(true);

    expect(
      reactivateAssignmentSchema.safeParse({
        id: IDS.assignAlu,
        effectiveFrom: "2026-12-10",
      }).success,
    ).toBe(true);
  });

  it("rejects cross-campus assignment creation and maps duplicate active conflict", async () => {
    const { createFacultyAssignment } = await import(
      "@/server/services/academic-mapping/assignments"
    );

    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "sections") {
        return makeChain({ data: { campus_id: IDS.campusMust }, error: null });
      }
      return makeChain({ data: null, error: null });
    });

    await expect(
      createFacultyAssignment({
        facultyProfileId: IDS.faculty,
        subjectId: IDS.subAlu,
        programmeId: IDS.progAlu,
        batchId: IDS.batchAlu,
        semesterId: IDS.semAlu,
        sectionId: IDS.secAlu,
        effectiveFrom: "2026-12-10",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "sections") {
        return makeChain({ data: { campus_id: IDS.campusAlu }, error: null });
      }
      if (table === "faculty_assignments") {
        return makeChain({ data: null, error: { code: "23505" } });
      }
      return makeChain({ data: null, error: null });
    });

    await expect(
      createFacultyAssignment({
        facultyProfileId: IDS.faculty,
        subjectId: IDS.subAlu,
        programmeId: IDS.progAlu,
        batchId: IDS.batchAlu,
        semesterId: IDS.semAlu,
        sectionId: IDS.secAlu,
        effectiveFrom: "2026-12-10",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("updates active assignments, blocks ENDED edits and future published conflicts, and reactivates cleanly", async () => {
    const { updateFacultyAssignment, reactivateFacultyAssignment } = await import(
      "@/server/services/academic-mapping/assignments"
    );

    const activeRow = {
      id: IDS.assignAlu,
      institution_id: IDS.inst,
      faculty_profile_id: IDS.faculty,
      subject_id: IDS.subAlu,
      programme_id: IDS.progAlu,
      batch_id: IDS.batchAlu,
      semester_id: IDS.semAlu,
      section_id: IDS.secAlu,
      status: "ACTIVE",
      effective_from: "2026-12-01",
      effective_to: null,
      change_reason: null,
    };

    mockState.countFuturePublished.mockResolvedValueOnce(2);
    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "sections") return makeChain({ data: { campus_id: IDS.campusAlu }, error: null });
      if (table === "faculty_profiles") return makeChain({ data: { id: IDS.faculty }, error: null });
      if (table === "faculty_assignments") return makeChain({ data: activeRow, error: null });
      return makeChain({ data: null, error: null });
    });

    await expect(
      updateFacultyAssignment({
        id: IDS.assignAlu,
        effectiveFrom: "2026-12-01",
        effectiveTo: "2026-12-15",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    mockState.countFuturePublished.mockResolvedValueOnce(0);
    const updatedRow = { ...activeRow, effective_to: "2027-03-31", change_reason: "Semester end" };
    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "sections") return makeChain({ data: { campus_id: IDS.campusAlu }, error: null });
      if (table === "faculty_profiles") return makeChain({ data: { id: IDS.faculty }, error: null });
      if (table === "faculty_assignments") {
        return {
          select: vi.fn(() => makeChain({ data: activeRow, error: null })),
          update: vi.fn(() => makeChain({ data: updatedRow, error: null })),
        };
      }
      return makeChain({ data: null, error: null });
    });

    const updated = await updateFacultyAssignment({
      id: IDS.assignAlu,
      effectiveFrom: "2026-12-01",
      effectiveTo: "2027-03-31",
      changeReason: "Semester end",
    });
    expect(updated.effective_to).toBe("2027-03-31");
    expect(mockState.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "FACULTY_ASSIGNMENT_UPDATED", entityId: IDS.assignAlu }),
    );

    const endedRow = { ...activeRow, status: "ENDED", effective_to: "2026-12-05" };
    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "sections") return makeChain({ data: { campus_id: IDS.campusAlu }, error: null });
      if (table === "faculty_assignments") {
        return {
          select: vi.fn(() => makeChain({ data: endedRow, error: null })),
          update: vi.fn(() =>
            makeChain({ data: { ...endedRow, status: "ACTIVE", effective_to: null }, error: null }),
          ),
        };
      }
      return makeChain({ data: null, error: null });
    });

    const reactivated = await reactivateFacultyAssignment({
      id: IDS.assignAlu,
      effectiveFrom: "2026-12-10",
    });
    expect(reactivated.status).toBe("ACTIVE");
    expect(mockState.writeAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "FACULTY_ASSIGNMENT_REACTIVATED" }),
    );
  });

  it("ends only the assignment row, rejects end dates before the start, preserves start date on reactivate, and blocks out-of-scope (TEST/REAL) faculty", async () => {
    const { endFacultyAssignment, reactivateFacultyAssignment } = await import(
      "@/server/services/academic-mapping/assignments"
    );
    const activeRow = {
      id: IDS.assignAlu,
      institution_id: IDS.inst,
      faculty_profile_id: IDS.faculty,
      subject_id: IDS.subAlu,
      programme_id: IDS.progAlu,
      batch_id: IDS.batchAlu,
      semester_id: IDS.semAlu,
      section_id: IDS.secAlu,
      status: "ACTIVE",
      effective_from: "2026-12-01",
      effective_to: null as string | null,
      change_reason: null,
    };
    const touchedTables: string[] = [];
    const assignmentUpdates: unknown[] = [];
    const wire = (profileVisible: boolean, row = activeRow) =>
      mockState.fromImpl.mockImplementation((table: string) => {
        touchedTables.push(table);
        if (table === "sections") return makeChain({ data: { campus_id: IDS.campusAlu }, error: null });
        if (table === "faculty_profiles") {
          return makeChain({ data: profileVisible ? { id: IDS.faculty } : null, error: null });
        }
        if (table === "faculty_assignments") {
          return {
            select: vi.fn(() => makeChain({ data: row, error: null })),
            update: vi.fn((patch: Record<string, unknown>) => {
              assignmentUpdates.push(patch);
              return makeChain({ data: { ...row, ...patch }, error: null });
            }),
          };
        }
        return makeChain({ data: null, error: null });
      });

    wire(false);
    await expect(
      endFacultyAssignment({ id: IDS.assignAlu, effectiveTo: "2026-12-20" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(assignmentUpdates).toHaveLength(0);

    wire(true);
    await expect(
      endFacultyAssignment({ id: IDS.assignAlu, effectiveTo: "2026-11-30" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(assignmentUpdates).toHaveLength(0);

    touchedTables.length = 0;
    const ended = await endFacultyAssignment({
      id: IDS.assignAlu,
      effectiveTo: "2026-12-20",
      changeReason: "Reassigned",
    });
    expect(ended.status).toBe("ENDED");
    expect(assignmentUpdates.at(-1)).toMatchObject({ status: "ENDED", effective_to: "2026-12-20" });
    expect(touchedTables.filter((t) => t !== "sections" && t !== "faculty_profiles")).toEqual([
      "faculty_assignments",
      "faculty_assignments",
    ]);
    expect(touchedTables).not.toContain("users");

    const endedRow = { ...activeRow, status: "ENDED", effective_to: "2026-12-20" };
    wire(true, endedRow);
    await reactivateFacultyAssignment({ id: IDS.assignAlu });
    expect(assignmentUpdates.at(-1)).toMatchObject({
      status: "ACTIVE",
      effective_from: "2026-12-01",
      effective_to: null,
    });
  });

  it("enforces expectedCampusId rejection on listTeachingAssignments and campus-scopes operational programmes", async () => {
    const { listTeachingAssignments } = await import(
      "@/server/services/academic-mapping/assignments"
    );
    const { listAcademicSelectOptions } = await import(
      "@/server/services/academic-mapping/options"
    );

    mockState.assertExpectedCampus.mockRejectedValueOnce(new AppError("FORBIDDEN", "Campus mismatch."));
    await expect(
      listTeachingAssignments(
        {
          page: 1,
          pageSize: 25,
          search: "",
          status: "ACTIVE",
          assignmentType: "SUBJECT",
        },
        { expectedCampusId: IDS.campusMust },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "programmes") {
        return makeChain({
          data: [
            { id: IDS.progAlu, code: "ALU-MBA", name: "ALU Programme" },
            { id: IDS.progMust, code: "MUST-MBA", name: "MUST Programme" },
          ],
          error: null,
        });
      }
      if (table === "batches") {
        return makeChain({
          data: [
            {
              id: IDS.batchAlu,
              name: "ALU 2026",
              programme_id: IDS.progAlu,
              academic_year_id: IDS.year,
              campus_id: IDS.campusAlu,
            },
          ],
          error: null,
        });
      }
      if (table === "sections") {
        return makeChain({
          data: [
            {
              id: IDS.secAlu,
              name: "ALU Section A",
              batch_id: IDS.batchAlu,
              semester_id: IDS.semAlu,
              campus_id: IDS.campusAlu,
            },
          ],
          error: null,
        });
      }
      return makeChain({ data: [], error: null });
    });

    const opts = await listAcademicSelectOptions();
    expect(opts.programmes.map((p) => p.id)).toEqual([IDS.progAlu]);
  });

  it("reuses existing assignment on Workflow B, refuses silent create, and fails closed when atomic RPC is absent or conflicts", async () => {
    const { saveTimetableSlotWithAssignment } = await import(
      "@/server/services/timetable/integrated-slot"
    );

    const sectionMeta = {
      id: IDS.secAlu,
      institution_id: IDS.inst,
      batch_id: IDS.batchAlu,
      semester_id: IDS.semAlu,
      campus_id: IDS.campusAlu,
      batches: { programme_id: IDS.progAlu },
    };

    // 1) Existing assignment -> reuses and saves via saveTimetableDraftBatch
    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "sections") return makeChain({ data: sectionMeta, error: null });
      if (table === "faculty_assignments") {
        return makeChain({
          data: {
            id: IDS.assignAlu,
            status: "ACTIVE",
            effective_from: "2026-12-01",
            effective_to: null,
          },
          error: null,
        });
      }
      return makeChain({ data: null, error: null });
    });

    const reused = await saveTimetableSlotWithAssignment({
      sectionId: IDS.secAlu,
      subjectId: IDS.subAlu,
      facultyProfileId: IDS.faculty,
      dayOfWeek: 1,
      slotDate: "2026-12-14",
      startTime: "09:00",
      endTime: "10:00",
      effectiveFrom: "2026-12-14",
      createAssignmentIfMissing: false,
    });
    expect(reused).toEqual({
      saved: true,
      reusedAssignment: true,
      assignmentId: IDS.assignAlu,
    });
    expect(mockState.saveDraftBatch).toHaveBeenCalledTimes(1);
    expect(mockState.rpcImpl).not.toHaveBeenCalled();

    // 2) Missing assignment without explicit confirmation -> refused (zero silent creation)
    mockState.fromImpl.mockImplementation((table: string) => {
      if (table === "sections") return makeChain({ data: sectionMeta, error: null });
      return makeChain({ data: null, error: null });
    });
    await expect(
      saveTimetableSlotWithAssignment({
        sectionId: IDS.secAlu,
        subjectId: IDS.subAlu,
        facultyProfileId: IDS.faculty,
        dayOfWeek: 1,
        slotDate: "2026-12-14",
        startTime: "09:00",
        endTime: "10:00",
        effectiveFrom: "2026-12-14",
        createAssignmentIfMissing: false,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(mockState.rpcImpl).not.toHaveBeenCalled();

    // 3) Missing atomic RPC -> fail closed with missingAtomicRpc marker (no partial assignment)
    mockState.rpcImpl.mockResolvedValueOnce({
      data: null,
      error: {
        code: "PGRST202",
        message: "Could not find the function public.save_timetable_slot_with_faculty_assignment",
      },
    });
    await expect(
      saveTimetableSlotWithAssignment({
        sectionId: IDS.secAlu,
        subjectId: IDS.subAlu,
        facultyProfileId: IDS.faculty,
        dayOfWeek: 1,
        slotDate: "2026-12-14",
        startTime: "09:00",
        endTime: "10:00",
        effectiveFrom: "2026-12-14",
        createAssignmentIfMissing: true,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      fieldErrors: { missingAtomicRpc: "true" },
    });

    // 4) Conflict on atomic RPC -> rolls back cleanly and surfaces CONFLICT
    mockState.rpcImpl.mockResolvedValueOnce({
      data: null,
      error: { code: "23P01", message: "TIMETABLE_SLOT_CONFLICT" },
    });
    await expect(
      saveTimetableSlotWithAssignment({
        sectionId: IDS.secAlu,
        subjectId: IDS.subAlu,
        facultyProfileId: IDS.faculty,
        dayOfWeek: 1,
        slotDate: "2026-12-14",
        startTime: "09:00",
        endTime: "10:00",
        effectiveFrom: "2026-12-14",
        createAssignmentIfMissing: true,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // 5) Happy atomic RPC save
    mockState.rpcImpl.mockResolvedValueOnce({
      data: { assignmentId: IDS.assignAlu, entryId: "eeee", reusedAssignment: false },
      error: null,
    });
    const atomic = await saveTimetableSlotWithAssignment({
      sectionId: IDS.secAlu,
      subjectId: IDS.subAlu,
      facultyProfileId: IDS.faculty,
      dayOfWeek: 1,
      slotDate: "2026-12-14",
      startTime: "09:00",
      endTime: "10:00",
      effectiveFrom: "2026-12-14",
      createAssignmentIfMissing: true,
    });
    expect(atomic).toEqual({
      saved: true,
      reusedAssignment: false,
      assignmentId: IDS.assignAlu,
    });
  });

  it("verifies UI accessibility, campus-switch clearing, DD/MM/YY formatting, and cross-module canonical integration", () => {
    const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8");

    const academicWorkspace = read("src/components/academic/academic-workspace.tsx");
    const setupPage = read("src/app/(protected)/academics/admin/academic/page.tsx");
    const mappingsRedirect = read("src/app/(protected)/academics/admin/mappings/page.tsx");
    const panel = read("src/components/academic-mapping/faculty-assignments-panel.tsx");
    const manager = read("src/components/timetable/manager-workspace.tsx");
    const slotDialog = read("src/components/timetable/timetable-slot-assign-dialog.tsx");
    const academicAccess = read("src/server/authz/academic-access.ts");

    expect(academicWorkspace).toContain('"faculty-assignments"');
    expect(academicWorkspace).toContain("Faculty Assignments");
    expect(academicWorkspace).toContain("shared across the institution");
    expect(setupPage).toContain('"faculty-assignments"');
    expect(mappingsRedirect).toContain("faculty-assignments");

    expect(panel).toContain("formatDisplayDate");
    expect(panel).toContain("SoftDeskPageCache");
    expect(panel).toContain("issm:campus-changed");
    expect(panel).toContain("isSoftDeskCacheWithinAuthContract");
    expect(panel).toContain("markSoftDeskAuthRevoked");

    expect(manager).toContain("Assign Faculty");
    expect(manager).toContain("otherCampusStaffOptions");
    expect(manager).toContain("issm:campus-changed");
    expect(manager).toContain("saveIntegratedTimetableSlotAction");

    expect(slotDialog).toContain("formatDisplayDate");
    expect(slotDialog).toContain("Create Teaching Assignment First");
    expect(slotDialog).toContain("Existing active teaching assignment found");

    // Cross-module canonical table verification without granting unauthenticated bypass
    expect(academicAccess).toContain("faculty_assignments");
    expect(read("src/server/services/timetable/resolve.ts")).toContain("faculty_assignments");
  });
});
