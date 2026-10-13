import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const requireAcademicAdmin = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
const provisionAuthUser = vi.hoisted(() => vi.fn());
const resolveActorCampusId = vi.hoisted(() => vi.fn());

function queryChain(data: unknown[] = []) {
  const builder = {
    select() {
      return builder;
    },
    eq() {
      return builder;
    },
    in() {
      return builder;
    },
    order() {
      return builder;
    },
    limit() {
      return builder;
    },
    then(onFulfilled: (value: unknown) => unknown) {
      return Promise.resolve({ data, error: null }).then(onFulfilled);
    },
  };
  return builder;
}

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/authz/require-user", () => ({
  requireAcademicAdmin,
}));

vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId,
}));

vi.mock("@/server/db/authenticated-client", () => ({
    createAuthenticatedServerClient: async () => ({
      rpc,
      from: (table: string) => {
        if (table === "sections") {
          return queryChain([{ id: "sec-1", campus_id: "campus-actor", name: "A" }]);
        }
        if (table === "campuses") {
          return queryChain([{ id: "campus-actor", name: "Main campus" }]);
        }
        return queryChain([]);
      },
    }),
}));

vi.mock("@/server/services/user-provisioning/provision", () => ({
  provisionAuthUser,
}));

import {
  activateAdmissionsStudentForAcademics,
  getAcademicsAdmissionsHandover,
  listAcademicsAdmissionsHandovers,
} from "@/server/services/academic-mapping/admissions-handover";

describe("academics admissions handover service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAcademicAdmin.mockResolvedValue({
      user: { id: "admin-1", institution_id: "inst-1" },
      roles: ["MODULE_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
    });
    resolveActorCampusId.mockResolvedValue("campus-actor");
  });

  it("lists handovers through paginated RPC for Academics Admin", async () => {
    rpc.mockResolvedValue({
      data: [
        {
          confirmation_id: "c1",
          campus_id: "campus-actor",
          handover_id: null,
          student_name: "Ada Lovelace",
          admission_number: "ISSM-ADMNO-2026-1",
          application_number: "APP-1",
          email: "ada@example.com",
          mobile: "999",
          programme_id: "p1",
          programme_name: "MBA",
          admission_date: "2026-10-01",
          admission_status: "CONFIRMED",
          handover_status: null,
          workspace_status: "READY",
          mapping_present: true,
          academic_year_label: "AY 2026",
          semester_name: "Semester 1",
          section_name: "Section A",
          specialization_name: null,
          student_profile_id: null,
          failure_code: null,
          failure_reason: null,
          last_attempt_at: null,
          readiness_summary: "Ready for academic activation",
          total_count: 1,
        },
      ],
      error: null,
    });

    const result = await listAcademicsAdmissionsHandovers({
      workspaceStatus: "READY",
      page: 1,
      pageSize: 20,
    });
    expect(rpc).toHaveBeenCalledWith(
      "academics_list_admission_handovers",
      expect.objectContaining({
        p_campus_id: "campus-actor",
        p_workspace_status: "READY",
      }),
    );
    expect(result.total).toBe(1);
    expect(result.items[0]?.workspaceStatus).toBe("READY");
  });

  it("blocks activation when mapping is missing", async () => {
    rpc.mockResolvedValue({
      data: [
        {
          confirmation_id: "c1",
          campus_id: "campus-actor",
          handover_id: null,
          student_name: "Ada",
          admission_number: "ISSM-ADMNO-2026-1",
          application_number: "APP-1",
          email: "ada@example.com",
          mobile: null,
          programme_id: "p1",
          programme_name: "MBA",
          admission_date: "2026-10-01",
          admission_status: "CONFIRMED",
          handover_status: null,
          workspace_status: "AWAITING_SETUP",
          mapping_present: false,
          academic_year_label: null,
          semester_name: null,
          section_name: null,
          specialization_name: null,
          student_profile_id: null,
          linked_user_id: null,
          resolved_user_id: null,
          register_number_preview: "ISSM-REG-2026-1",
          can_activate: false,
          failure_code: null,
          failure_reason: null,
          last_attempt_at: null,
          readiness_summary: "Admissions academic mapping required",
          mapping_note: "Contact Admissions Admin",
        },
      ],
      error: null,
    });

    await expect(
      activateAdmissionsStudentForAcademics({ confirmationId: "c1" }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: "University is not set.",
    });
    expect(provisionAuthUser).not.toHaveBeenCalled();
  });

  it("blocks activation for ambiguous identity exceptions", async () => {
    rpc.mockResolvedValue({
      data: [
        {
          confirmation_id: "c1",
          campus_id: "campus-actor",
          handover_id: "h1",
          student_name: "Ada",
          admission_number: "ISSM-ADMNO-2026-1",
          application_number: "APP-1",
          email: "ada@example.com",
          mobile: null,
          programme_id: "p1",
          programme_name: "MBA",
          admission_date: "2026-10-01",
          admission_status: "CONFIRMED",
          handover_status: "NEEDS_REVIEW",
          workspace_status: "EXCEPTIONS",
          mapping_present: true,
          academic_year_label: "AY",
          semester_name: "S1",
          section_name: "A",
          specialization_name: null,
          student_profile_id: null,
          linked_user_id: null,
          resolved_user_id: null,
          register_number_preview: "ISSM-REG-2026-1",
          can_activate: false,
          failure_code: "IDENTITY_AMBIGUOUS",
          failure_reason: "Multiple matches",
          last_attempt_at: "2026-10-01T00:00:00Z",
          readiness_summary: "Handover requires Admissions review",
          mapping_note: "intake note",
        },
      ],
      error: null,
    });

    await expect(
      activateAdmissionsStudentForAcademics({ confirmationId: "c1" }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: expect.stringMatching(/identity/i),
    });
  });

  it("activates ready students through academics finalize RPC and is idempotent when already activated", async () => {
    rpc
      .mockResolvedValueOnce({
        data: [
          {
            confirmation_id: "c1",
          campus_id: "campus-actor",
            handover_id: null,
            student_name: "Ada",
            admission_number: "ISSM-ADMNO-2026-1",
            application_number: "APP-1",
            email: "ada@example.com",
            mobile: null,
            programme_id: "p1",
            programme_name: "MBA",
            admission_date: "2026-10-01",
            admission_status: "CONFIRMED",
            handover_status: null,
            workspace_status: "READY",
            mapping_present: true,
            academic_year_label: "AY",
            semester_name: "S1",
            section_name: "A",
            specialization_name: null,
            student_profile_id: null,
            linked_user_id: "u1",
            resolved_user_id: "u1",
            register_number_preview: "ISSM-REG-2026-1",
            can_activate: true,
            failure_code: null,
            failure_reason: null,
            last_attempt_at: null,
            readiness_summary: "Ready",
            mapping_note: "intake",
            awarding_university_name: "Alagappa",
          },
        ],
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: "h1",
          student_profile_id: "sp1",
          status: "COMPLETED",
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: [
          {
            confirmation_id: "c1",
          campus_id: "campus-actor",
            handover_id: "h1",
            student_name: "Ada",
            admission_number: "ISSM-ADMNO-2026-1",
            application_number: "APP-1",
            email: "ada@example.com",
            mobile: null,
            programme_id: "p1",
            programme_name: "MBA",
            admission_date: "2026-10-01",
            admission_status: "CONFIRMED",
            handover_status: "COMPLETED",
            workspace_status: "ACTIVATED",
            mapping_present: true,
            academic_year_label: "AY",
            semester_name: "S1",
            section_name: "A",
            specialization_name: null,
            student_profile_id: "sp1",
            linked_user_id: "u1",
            resolved_user_id: "u1",
            register_number_preview: "ISSM-REG-2026-1",
            can_activate: false,
            failure_code: null,
            failure_reason: null,
            last_attempt_at: null,
            readiness_summary: "Activated",
            mapping_note: "intake",
          },
        ],
        error: null,
      });

    provisionAuthUser.mockResolvedValue({
      id: "u1",
      email: "ada@example.com",
      reused: false,
      provisioned: true,
    });

    const first = await activateAdmissionsStudentForAcademics({
      confirmationId: "c1",
      houseId: "house-1",
      batchId: "batch-1",
      semesterId: "sem-1",
      sectionId: "sec-1",
    });
    expect(first.studentProfileId).toBe("sp1");
    expect(first.alreadyCompleted).toBe(false);
    expect(rpc).toHaveBeenCalledWith(
      "academics_finalize_admission_student_handover",
      expect.objectContaining({
        p_confirmation_id: "c1",
        p_user_id: "u1",
        p_campus_id: "campus-actor",
        p_house_id: "house-1",
      }),
    );

    const second = await activateAdmissionsStudentForAcademics({ confirmationId: "c1" });
    expect(second.alreadyCompleted).toBe(true);
    expect(second.studentProfileId).toBe("sp1");
  });

  it("does not provision or activate when Admissions has not resolved an identity", async () => {
    rpc.mockResolvedValue({
      data: [
        {
          confirmation_id: "c1",
          campus_id: "campus-actor",
          handover_id: null,
          student_name: "Ada",
          admission_number: "ISSM-ADMNO-2026-1",
          application_number: "APP-1",
          email: "ada@example.com",
          mobile: null,
          programme_id: "p1",
          programme_name: "MBA",
          admission_date: "2026-10-01",
          admission_status: "CONFIRMED",
          handover_status: null,
          workspace_status: "EXCEPTIONS",
          mapping_present: true,
          academic_year_label: "AY",
          semester_name: "S1",
          section_name: "A",
          specialization_name: null,
          student_profile_id: null,
          linked_user_id: null,
          resolved_user_id: null,
          register_number_preview: "ISSM-REG-2026-1",
          can_activate: false,
          failure_code: null,
          failure_reason: null,
          last_attempt_at: null,
          readiness_summary: "Admissions identity resolution is required before activation",
          mapping_note: "intake",
        },
      ],
      error: null,
    });

    await expect(
      activateAdmissionsStudentForAcademics({ confirmationId: "c1" }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: "Admissions identity resolution is required before activation.",
    });
    expect(provisionAuthUser).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("maps forbidden RPC errors for unauthorized roles", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "ACADEMICS_FORBIDDEN: you do not have access" },
    });
    await expect(getAcademicsAdmissionsHandover("c1")).rejects.toBeInstanceOf(AppError);
    await expect(getAcademicsAdmissionsHandover("c1")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
