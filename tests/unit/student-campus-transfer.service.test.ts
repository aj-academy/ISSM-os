import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";

vi.mock("server-only", () => ({}));

const ALU = "11111111-1111-4111-8111-111111111111";
const MUST = "22222222-2222-4222-8222-222222222222";
const STUDENT = "33333333-3333-4333-8333-333333333333";
const TRANSFER = "44444444-4444-4444-8444-444444444444";

const h = vi.hoisted(() => ({
  roles: ["MODULE_ADMIN"] as RoleCode[],
  moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }] as ModuleRoleAssignment[],
  rpc: vi.fn(),
  from: vi.fn(),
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

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    rpc: h.rpc,
    from: h.from,
  }),
}));

import {
  listStudentCampusTransferHistory,
  sessionMayInitiateAcademicCampusTransfer,
  sessionMayInitiateAdmissionsCampusTransfer,
  sessionMayInitiateCampusTransfer,
  transferStudentCampus,
} from "@/server/services/campuses/transfer";

function session(roles: RoleCode[], moduleRoles: ModuleRoleAssignment[] = []) {
  return { roles, moduleRoles };
}

describe("student campus transfer service", () => {
  beforeEach(() => {
    h.roles = ["MODULE_ADMIN"];
    h.moduleRoles = [{ module: "ACADEMICS", role: "MODULE_ADMIN" }];
    h.rpc.mockReset();
    h.from.mockReset();
    h.rpc.mockResolvedValue({
      data: {
        id: TRANSFER,
        student_profile_id: STUDENT,
        from_campus_id: ALU,
        to_campus_id: MUST,
        effective_on: "2026-10-13",
        status: "READY_FOR_ALLOCATION",
      },
      error: null,
    });
  });

  it("allows GSA, academics admin, and admissions admin", () => {
    expect(
      sessionMayInitiateCampusTransfer(session(["GLOBAL_SUPER_ADMIN"])),
    ).toBe(true);
    expect(
      sessionMayInitiateCampusTransfer(
        session(["MODULE_ADMIN"], [{ module: "ACADEMICS", role: "MODULE_ADMIN" }]),
      ),
    ).toBe(true);
    expect(
      sessionMayInitiateCampusTransfer(
        session(["MODULE_ADMIN"], [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
      ),
    ).toBe(true);
  });

  it("keeps each module's transfer button on that module's admin", () => {
    const academics = session(["MODULE_ADMIN"], [{ module: "ACADEMICS", role: "MODULE_ADMIN" }]);
    const admissions = session(["MODULE_ADMIN"], [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]);
    expect(sessionMayInitiateAcademicCampusTransfer(academics)).toBe(true);
    expect(sessionMayInitiateAcademicCampusTransfer(admissions)).toBe(false);
    expect(sessionMayInitiateAdmissionsCampusTransfer(admissions)).toBe(true);
    expect(sessionMayInitiateAdmissionsCampusTransfer(academics)).toBe(false);
    expect(sessionMayInitiateAcademicCampusTransfer(session(["FACULTY"]))).toBe(false);
    expect(sessionMayInitiateAdmissionsCampusTransfer(session(["STUDENT"]))).toBe(false);
    expect(sessionMayInitiateAdmissionsCampusTransfer(session(["PLACEMENT_COORDINATOR"]))).toBe(false);
  });
  it("denies faculty, student, and placement coordinator", () => {
    expect(sessionMayInitiateCampusTransfer(session(["FACULTY"]))).toBe(false);
    expect(sessionMayInitiateCampusTransfer(session(["STUDENT"]))).toBe(false);
    expect(sessionMayInitiateCampusTransfer(session(["PLACEMENT_COORDINATOR"]))).toBe(false);
    expect(
      sessionMayInitiateCampusTransfer(
        session(["MODULE_ADMIN"], [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }]),
      ),
    ).toBe(false);
  });

  it("sends only the target campus and returns ready for allocation", async () => {
    const result = await transferStudentCampus({
      studentProfileId: STUDENT,
      toCampusId: MUST,
      effectiveOn: "2026-10-13",
      reason: "Family relocation",
      note: "ALU to MUST",
    });
    expect(h.rpc).toHaveBeenCalledWith("transfer_student_campus", {
      p_student_profile_id: STUDENT,
      p_to_campus_id: MUST,
      p_effective_on: "2026-10-13",
      p_reason: "Family relocation",
      p_note: "ALU to MUST",
    });
    const args = h.rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(args).not.toHaveProperty("p_from_campus_id");
    expect(args).not.toHaveProperty("p_institution_id");
    expect(args).not.toHaveProperty("p_section_id");
    expect(args).not.toHaveProperty("p_house_id");
    expect(result).toMatchObject({
      id: TRANSFER,
      studentProfileId: STUDENT,
      fromCampusId: ALU,
      toCampusId: MUST,
      status: "READY_FOR_ALLOCATION",
    });
  });

  it("rejects a caller-supplied source campus", async () => {
    await expect(
      transferStudentCampus({
        studentProfileId: STUDENT,
        toCampusId: MUST,
        effectiveOn: "2026-10-13",
        reason: "Move",
        fromCampusId: ALU,
      } as never),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("maps a target-campus admin denial and a second open transfer", async () => {
    h.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "CAMPUS_FORBIDDEN", code: "P0001" },
    });
    await expect(
      transferStudentCampus({
        studentProfileId: STUDENT,
        toCampusId: MUST,
        effectiveOn: "2026-10-13",
        reason: "Move",
      }),
    ).rejects.toBeInstanceOf(AppError);

    h.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "SAME_CAMPUS", code: "P0001" },
    });
    await expect(
      transferStudentCampus({
        studentProfileId: STUDENT,
        toCampusId: ALU,
        effectiveOn: "2026-10-13",
        reason: "Move",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    h.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "CAMPUS_INACTIVE", code: "P0001" },
    });
    await expect(
      transferStudentCampus({
        studentProfileId: STUDENT,
        toCampusId: MUST,
        effectiveOn: "2026-10-13",
        reason: "Move",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    h.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "TRANSFER_ALREADY_OPEN", code: "P0001" },
    });
    await expect(
      transferStudentCampus({
        studentProfileId: STUDENT,
        toCampusId: MUST,
        effectiveOn: "2026-10-13",
        reason: "Move",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    h.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "STUDENT_NOT_FOUND", code: "P0001" },
    });
    await expect(
      transferStudentCampus({
        studentProfileId: STUDENT,
        toCampusId: MUST,
        effectiveOn: "2026-10-13",
        reason: "Move",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("does not call the database for faculty", async () => {
    h.roles = ["FACULTY"];
    h.moduleRoles = [];
    await expect(
      transferStudentCampus({
        studentProfileId: STUDENT,
        toCampusId: MUST,
        effectiveOn: "2026-10-13",
        reason: "Move",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("loads transfer history via RLS-enforced table query without referencing nonexistent scope_id RPC", async () => {
    const order = vi.fn().mockResolvedValue({
      data: [
        {
          id: TRANSFER,
          from_campus_id: ALU,
          to_campus_id: MUST,
          effective_on: "2026-10-13",
          reason: "Relocation",
          status: "COMPLETED",
          completed_at: "2026-10-15T10:00:00Z",
          from_campus: { code: "ALU", name: "Alagappa Campus" },
          to_campus: { code: "MUST", name: "Main Campus" },
          initiator: { full_name: "QA Admin" },
        },
      ],
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    h.from.mockReturnValue({ select });

    const rows = await listStudentCampusTransferHistory(STUDENT);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.from).toHaveBeenCalledWith("student_campus_transfers");
    expect(select).toHaveBeenCalledWith(expect.not.stringContaining("scope_id"));
    expect(eq).toHaveBeenCalledWith("student_profile_id", STUDENT);
    expect(rows).toEqual([
      {
        id: TRANSFER,
        fromCampusId: ALU,
        fromCampusCode: "ALU",
        fromCampusName: "Alagappa Campus",
        toCampusId: MUST,
        toCampusCode: "MUST",
        toCampusName: "Main Campus",
        effectiveOn: "2026-10-13",
        reason: "Relocation",
        status: "COMPLETED",
        initiatedByName: "QA Admin",
        completedAt: "2026-10-15T10:00:00Z",
      },
    ]);
  });

  it("returns empty transfer history without querying database for unauthorized roles or invalid student IDs", async () => {
    h.roles = ["FACULTY"];
    h.moduleRoles = [];
    expect(await listStudentCampusTransferHistory(STUDENT)).toEqual([]);
    expect(h.from).not.toHaveBeenCalled();

    h.roles = ["MODULE_ADMIN"];
    h.moduleRoles = [{ module: "ACADEMICS", role: "MODULE_ADMIN" }];
    expect(await listStudentCampusTransferHistory("not-a-uuid")).toEqual([]);
    expect(h.from).not.toHaveBeenCalled();
  });
});
