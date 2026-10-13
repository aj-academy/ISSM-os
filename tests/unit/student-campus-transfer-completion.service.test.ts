import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";

vi.mock("server-only", () => ({}));

const ALU = "11111111-1111-4111-8111-111111111111";
const MUST = "22222222-2222-4222-8222-222222222222";
const STUDENT = "33333333-3333-4333-8333-333333333333";
const TRANSFER = "44444444-4444-4444-8444-444444444444";
const BATCH = "55555555-5555-4555-8555-555555555555";
const SEMESTER = "66666666-6666-4666-8666-666666666666";
const SECTION = "77777777-7777-4777-8777-777777777777";
const HOUSE = "88888888-8888-4888-8888-888888888888";

const h = vi.hoisted(() => ({
  roles: ["MODULE_ADMIN"] as RoleCode[],
  moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }] as ModuleRoleAssignment[],
  campusId: "22222222-2222-4222-8222-222222222222",
  rpc: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser: async () => ({
    roles: h.roles,
    moduleRoles: h.moduleRoles,
    user: { id: "user-1", institution_id: "inst-1", status: "ACTIVE" },
  }),
}));

vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId: async () => h.campusId,
  listActiveCampuses: async () => [],
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    rpc: h.rpc,
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: h.maybeSingle,
        }),
      }),
    }),
  }),
}));

import {
  completeStudentCampusTransfer,
  sessionMayCompleteCampusTransfer,
} from "@/server/services/campuses/transfer";

function session(roles: RoleCode[], moduleRoles: ModuleRoleAssignment[] = []) {
  return { roles, moduleRoles };
}

describe("student campus transfer completion service", () => {
  beforeEach(() => {
    h.roles = ["MODULE_ADMIN"];
    h.moduleRoles = [{ module: "ACADEMICS", role: "MODULE_ADMIN" }];
    h.campusId = MUST;
    h.rpc.mockReset();
    h.maybeSingle.mockReset();
    h.maybeSingle.mockResolvedValue({
      data: { id: TRANSFER, to_campus_id: MUST, status: "READY_FOR_ALLOCATION" },
      error: null,
    });
    h.rpc.mockResolvedValue({
      data: {
        id: TRANSFER,
        student_profile_id: STUDENT,
        from_campus_id: ALU,
        to_campus_id: MUST,
        effective_on: "2026-10-13",
        status: "COMPLETED",
        completed_at: "2026-10-13T10:00:00.000Z",
      },
      error: null,
    });
  });

  it("allows only GSA and academics admin to complete", () => {
    expect(sessionMayCompleteCampusTransfer(session(["GLOBAL_SUPER_ADMIN"]))).toBe(true);
    expect(
      sessionMayCompleteCampusTransfer(
        session(["MODULE_ADMIN"], [{ module: "ACADEMICS", role: "MODULE_ADMIN" }]),
      ),
    ).toBe(true);
    expect(
      sessionMayCompleteCampusTransfer(
        session(["MODULE_ADMIN"], [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
      ),
    ).toBe(false);
    expect(sessionMayCompleteCampusTransfer(session(["FACULTY"]))).toBe(false);
    expect(sessionMayCompleteCampusTransfer(session(["STUDENT"]))).toBe(false);
    expect(sessionMayCompleteCampusTransfer(session(["PLACEMENT_COORDINATOR"]))).toBe(false);
    expect(
      sessionMayCompleteCampusTransfer(
        session(["MODULE_ADMIN"], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
      ),
    ).toBe(false);
  });

  it("sends the transfer and target academic ids only", async () => {
    const result = await completeStudentCampusTransfer({
      transferId: TRANSFER,
      batchId: BATCH,
      semesterId: SEMESTER,
      sectionId: SECTION,
      houseId: HOUSE,
    });
    expect(h.rpc).toHaveBeenCalledWith("complete_student_campus_transfer", {
      p_transfer_id: TRANSFER,
      p_batch_id: BATCH,
      p_semester_id: SEMESTER,
      p_section_id: SECTION,
      p_house_id: HOUSE,
    });
    const args = h.rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(args).not.toHaveProperty("p_student_profile_id");
    expect(args).not.toHaveProperty("p_to_campus_id");
    expect(args).not.toHaveProperty("p_mentor_id");
    expect(args).not.toHaveProperty("p_class_teacher_id");
    expect(result.status).toBe("COMPLETED");
    expect(result.studentProfileId).toBe(STUDENT);
  });

  it("rejects a caller-supplied student or campus and a source-campus actor", async () => {
    await expect(
      completeStudentCampusTransfer({
        transferId: TRANSFER,
        batchId: BATCH,
        semesterId: SEMESTER,
        sectionId: SECTION,
        houseId: HOUSE,
        studentProfileId: STUDENT,
      } as never),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.rpc).not.toHaveBeenCalled();

    h.campusId = ALU;
    await expect(
      completeStudentCampusTransfer({
        transferId: TRANSFER,
        batchId: BATCH,
        semesterId: SEMESTER,
        sectionId: SECTION,
        houseId: HOUSE,
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("does not call the database for faculty, students, admissions, or placement", async () => {
    for (const next of [
      { roles: ["FACULTY"] as RoleCode[], moduleRoles: [] as ModuleRoleAssignment[] },
      { roles: ["STUDENT"] as RoleCode[], moduleRoles: [] as ModuleRoleAssignment[] },
      {
        roles: ["MODULE_ADMIN"] as RoleCode[],
        moduleRoles: [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }] as ModuleRoleAssignment[],
      },
      {
        roles: ["MODULE_ADMIN"] as RoleCode[],
        moduleRoles: [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }] as ModuleRoleAssignment[],
      },
    ]) {
      h.roles = next.roles;
      h.moduleRoles = next.moduleRoles;
      await expect(
        completeStudentCampusTransfer({
          transferId: TRANSFER,
          batchId: BATCH,
          semesterId: SEMESTER,
          sectionId: SECTION,
          houseId: HOUSE,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.maybeSingle).not.toHaveBeenCalled();
  });

  it("maps a wrong-campus section denial from the database", async () => {
    h.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "SECTION_CAMPUS_MISMATCH", code: "P0001" },
    });
    await expect(
      completeStudentCampusTransfer({
        transferId: TRANSFER,
        batchId: BATCH,
        semesterId: SEMESTER,
        sectionId: SECTION,
        houseId: HOUSE,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    h.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "HOUSE_CAMPUS_MISMATCH", code: "P0001" },
    });
    await expect(
      completeStudentCampusTransfer({
        transferId: TRANSFER,
        batchId: BATCH,
        semesterId: SEMESTER,
        sectionId: SECTION,
        houseId: HOUSE,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
