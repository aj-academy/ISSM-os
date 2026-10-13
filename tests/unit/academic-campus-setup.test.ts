import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const requireActiveUser = vi.hoisted(() => vi.fn());
const resolveActorCampusId = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
const writeAuditLog = vi.hoisted(() => vi.fn());

type TableState = {
  row: unknown;
  singleRow?: unknown;
  rows: unknown;
  error: { code?: string; message?: string } | null;
  singleError?: { code?: string; message?: string } | null;
};

const tables = vi.hoisted(() => new Map<string, TableState>());
const inserts = vi.hoisted(() => [] as Array<{ table: string; payload: Record<string, unknown> }>);
const updates = vi.hoisted(() => [] as string[]);
const deletes = vi.hoisted(() => [] as string[]);

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser,
}));

vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId,
}));

vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog,
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({ rpc, from }),
}));

import {
  assertClientCampusMatches,
  assignAcademicHouseMentor,
  assignSectionClassTeacher,
  getAcademicHouse,
  getSectionClassTeacherDetail,
  inheritSectionCampus,
  listAcademicHouses,
  mapCampusSetupError,
  resolveSetupCampus,
  setAcademicHouseStatus,
  visibleInNormalSetupList,
} from "@/server/services/academic-mapping/campus-setup";
import { createBatch, createSection } from "@/server/services/academic-masters/write";

const INST = "11111111-1111-4111-8111-111111111111";
const ALU = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MUST = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROG = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const BATCH = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const SEM = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const HOUSE = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const FACULTY_USER = "99999999-9999-4999-8999-999999999999";

function setTable(table: string, state: Partial<TableState>) {
  tables.set(table, {
    row: null,
    rows: [],
    error: null,
    ...state,
  });
}

function builder(table: string) {
  const state = tables.get(table) ?? { row: null, rows: [], error: null };
  const api: Record<string, unknown> = {};
  const chain = () => api;
  for (const method of ["select", "eq", "in", "order", "limit", "neq", "range"]) {
    api[method] = vi.fn(chain);
  }
  api.or = vi.fn(chain);
  api.insert = vi.fn((payload: Record<string, unknown>) => {
    inserts.push({ table, payload });
    return api;
  });
  api.update = vi.fn(() => {
    updates.push(table);
    return api;
  });
  api.delete = vi.fn(() => {
    deletes.push(table);
    return api;
  });
  api.maybeSingle = vi.fn(async () => ({ data: state.row, error: state.error }));
  api.single = vi.fn(async () => ({
    data: state.singleRow !== undefined ? state.singleRow : state.row,
    error: state.singleError !== undefined ? state.singleError : state.error,
  }));
  api.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve({ data: state.rows, error: state.error }).then(resolve, reject);
  return api;
}

describe("academic campus setup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tables.clear();
    inserts.length = 0;
    updates.length = 0;
    deletes.length = 0;
    requireActiveUser.mockResolvedValue({
      user: { id: "admin-1", institution_id: INST },
      roles: ["SUPER_ADMIN"],
    });
    resolveActorCampusId.mockResolvedValue(ALU);
    writeAuditLog.mockResolvedValue(undefined);
    rpc.mockResolvedValue({ data: "assignment-1", error: null });
    from.mockImplementation((table: string) => builder(table));
    setTable("campuses", {
      row: { id: ALU, code: "ALU", name: "Alagappa", status: "ACTIVE" },
    });
  });

  it("derives the actor campus and rejects a different client campus", async () => {
    await expect(resolveSetupCampus()).resolves.toEqual({
      id: ALU,
      code: "ALU",
      name: "Alagappa",
    });
    await expect(resolveSetupCampus(ALU)).resolves.toMatchObject({ id: ALU });
    await expect(resolveSetupCampus(MUST)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(() => assertClientCampusMatches(ALU, MUST)).toThrow(AppError);
    expect(() => assertClientCampusMatches("", null)).toThrow(AppError);
  });

  it("fails closed when campus selection is missing or ambiguous", async () => {
    resolveActorCampusId.mockRejectedValue(
      new AppError("VALIDATION_ERROR", "Select a campus before creating campus-scoped users."),
    );
    await expect(resolveSetupCampus()).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    resolveActorCampusId.mockRejectedValue(
      new AppError("FORBIDDEN", "Campus access is ambiguous and cannot be used."),
    );
    await expect(resolveSetupCampus(ALU)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("stores the derived campus on a new batch and refuses a client override", async () => {
    setTable("programmes", {
      row: { id: PROG, institution_id: INST, status: "ACTIVE" },
    });
    setTable("batches", {
      singleRow: { id: BATCH, name: "MBA Cohort", programme_id: PROG, status: "ACTIVE" },
    });

    await createBatch({ programmeId: PROG, name: "MBA Cohort", code: "MBA26" });
    expect(inserts).toContainEqual({
      table: "batches",
      payload: expect.objectContaining({ campus_id: ALU, programme_id: PROG, name: "MBA Cohort" }),
    });

    inserts.length = 0;
    await expect(
      createBatch({ programmeId: PROG, name: "Other", code: "X", campusId: MUST }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(inserts).toEqual([]);
  });

  it("maps CAMPUS_IMMUTABLE when a batch campus can no longer change", async () => {
    expect(() => mapCampusSetupError({ message: "CAMPUS_IMMUTABLE" })).toThrow(AppError);
    try {
      mapCampusSetupError({ message: "CAMPUS_IMMUTABLE" });
    } catch (error) {
      expect(error).toMatchObject({
        code: "VALIDATION_ERROR",
        safeMessage: "Campus cannot change after dependent records exist.",
      });
    }

    setTable("programmes", {
      row: { id: PROG, institution_id: INST, status: "ACTIVE" },
    });
    setTable("batches", { singleError: { message: "CAMPUS_IMMUTABLE" }, singleRow: null });
    await expect(createBatch({ programmeId: PROG, name: "MBA Cohort" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("inherits section campus from the batch and denies another campus", async () => {
    expect(
      inheritSectionCampus({ actorCampusId: ALU, batchCampusId: ALU, clientCampusId: null }),
    ).toBe(ALU);
    expect(() =>
      inheritSectionCampus({ actorCampusId: ALU, batchCampusId: ALU, clientCampusId: MUST }),
    ).toThrow(AppError);
    expect(() =>
      inheritSectionCampus({ actorCampusId: ALU, batchCampusId: MUST, clientCampusId: null }),
    ).toThrow(AppError);
    expect(() =>
      inheritSectionCampus({ actorCampusId: ALU, batchCampusId: null, clientCampusId: null }),
    ).toThrow(AppError);

    setTable("batches", {
      row: {
        id: BATCH,
        institution_id: INST,
        programme_id: PROG,
        status: "ACTIVE",
        campus_id: ALU,
      },
    });
    setTable("semesters", {
      row: { id: SEM, institution_id: INST, programme_id: PROG, status: "ACTIVE" },
    });
    setTable("sections", {
      singleRow: { id: "section-1", name: "A", status: "ACTIVE" },
    });

    await createSection({ batchId: BATCH, semesterId: SEM, name: "A", code: "A" });
    expect(inserts).toContainEqual({
      table: "sections",
      payload: expect.objectContaining({
        campus_id: ALU,
        batch_id: BATCH,
        name: "A",
      }),
    });
    expect(inserts.find((entry) => entry.table === "sections")?.payload).not.toHaveProperty(
      "campusId",
    );

    inserts.length = 0;
    setTable("batches", {
      row: {
        id: BATCH,
        institution_id: INST,
        programme_id: PROG,
        status: "ACTIVE",
        campus_id: MUST,
      },
    });
    await expect(
      createSection({ batchId: BATCH, semesterId: SEM, name: "A", code: "A" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(inserts.filter((entry) => entry.table === "sections")).toEqual([]);
  });

  it("hides legacy null-campus rows and other campuses from the setup list", async () => {
    expect(visibleInNormalSetupList(null, ALU)).toBe(false);
    expect(visibleInNormalSetupList(MUST, ALU)).toBe(false);
    expect(visibleInNormalSetupList(ALU, ALU)).toBe(true);

    setTable("academic_houses", {
      rows: [
        {
          id: HOUSE,
          campus_id: ALU,
          code: "PEGASUS",
          name: "Pegasus",
          status: "ACTIVE",
          display_order: 5,
        },
        {
          id: "must-house",
          campus_id: MUST,
          code: "PEGASUS",
          name: "Pegasus",
          status: "ACTIVE",
          display_order: 5,
        },
        {
          id: "legacy-house",
          campus_id: null,
          code: "LEGACY",
          name: "Legacy",
          status: "ACTIVE",
          display_order: 99,
        },
      ],
    });

    const houses = await listAcademicHouses();
    expect(houses.map((house) => house.id)).toEqual([HOUSE]);
    expect(houses[0]?.campusName).toBe("Alagappa");
  });

  it("denies a direct house or section id from another campus", async () => {
    setTable("academic_houses", {
      rows: [
        {
          id: HOUSE,
          campus_id: MUST,
          code: "PHOENIX",
          name: "Phoenix",
          status: "ACTIVE",
          display_order: 2,
        },
      ],
    });
    await expect(getAcademicHouse(HOUSE)).rejects.toMatchObject({ code: "FORBIDDEN" });

    requireActiveUser.mockResolvedValue({
      user: { id: "faculty-1", institution_id: INST },
      roles: ["FACULTY"],
    });
    setTable("sections", {
      row: { id: "must-section", name: "A", campus_id: MUST, batch_id: BATCH, status: "ACTIVE" },
    });
    await expect(getSectionClassTeacherDetail("must-section")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("deactivates a house through update and never deletes it", async () => {
    setTable("academic_houses", {
      row: {
        id: HOUSE,
        campus_id: ALU,
        code: "PEGASUS",
        name: "Pegasus",
        status: "ACTIVE",
        display_order: 5,
      },
    });

    await setAcademicHouseStatus({ houseId: HOUSE, status: "INACTIVE", reason: "Paused" });

    expect(rpc).toHaveBeenCalledWith("update_academic_house", {
      p_house_id: HOUSE,
      p_campus_id: ALU,
      p_name: "Pegasus",
      p_display_order: 5,
      p_status: "INACTIVE",
      p_reason: "Paused",
    });
    expect(deletes).toEqual([]);
    expect(updates).toEqual([]);
    expect(rpc).not.toHaveBeenCalledWith("delete_academic_house", expect.anything());
  });

  it("changes a mentor by calling close-and-insert and leaves history rows untouched", async () => {
    setTable("academic_houses", {
      row: {
        id: HOUSE,
        campus_id: ALU,
        code: "LOXODONT",
        name: "Loxodont",
        status: "ACTIVE",
        display_order: 3,
      },
    });

    await assignAcademicHouseMentor({
      houseId: HOUSE,
      facultyUserId: FACULTY_USER,
      reason: "Rotation",
    });

    expect(rpc).toHaveBeenCalledWith("assign_academic_house_mentor", {
      p_house_id: HOUSE,
      p_faculty_user_id: FACULTY_USER,
      p_campus_id: ALU,
      p_reason: "Rotation",
    });
    expect(updates).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it("changes a class teacher by calling close-and-insert and leaves history rows untouched", async () => {
    setTable("sections", {
      row: { id: "section-1", name: "A", campus_id: ALU, batch_id: BATCH, status: "ACTIVE" },
    });

    await assignSectionClassTeacher({
      sectionId: "section-1",
      facultyUserId: FACULTY_USER,
      reason: "New class teacher",
    });

    expect(rpc).toHaveBeenCalledWith("assign_section_class_teacher", {
      p_section_id: "section-1",
      p_faculty_user_id: FACULTY_USER,
      p_campus_id: ALU,
      p_reason: "New class teacher",
    });
    expect(updates).toEqual([]);
    expect(deletes).toEqual([]);
  });
});
