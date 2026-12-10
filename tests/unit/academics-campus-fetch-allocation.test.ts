import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { academicsSetupStatusLabel } from "@/lib/academic/admissions-handover-status";

const requireAcademicAdmin = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
const provisionAuthUser = vi.hoisted(() => vi.fn());
const resolveActorCampusId = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());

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
  createAuthenticatedServerClient: async () => ({ rpc, from }),
}));
vi.mock("@/server/services/user-provisioning/provision", () => ({
  provisionAuthUser,
}));

import {
  ADMISSION_HANDOVER_HOUSE_ASSIGN_ON_ACTIVATE,
  activateAdmissionsStudentForAcademics,
  getAcademicsAdmissionsHandover,
  listAcademicsAdmissionsHandovers,
  trustedAdmissionUserId,
} from "@/server/services/academic-mapping/admissions-handover";

const ALU = "alu-campus";
const MUST = "must-campus";

function listRow(overrides: Record<string, unknown> = {}) {
  return {
    confirmation_id: "alu-conf",
    handover_id: null,
    student_name: "Alu Student",
    admission_number: "ISSM-ADMNO-ALU-1",
    application_number: "APP-ALU",
    email: "alu@example.com",
    mobile: null,
    programme_id: "p1",
    programme_name: "MBA",
    admission_date: "2026-10-01",
    admission_status: "CONFIRMED",
    handover_status: null,
    workspace_status: "READY",
    mapping_present: true,
    academic_year_label: "AY 2026",
    semester_name: "Semester 1",
    section_name: "A",
    specialization_name: null,
    student_profile_id: null,
    failure_code: null,
    failure_reason: null,
    last_attempt_at: null,
    readiness_summary: "Ready for academic activation",
    total_count: 1,
    campus_id: ALU,
    awarding_university_name: "State University",
    ...overrides,
  };
}

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    ...listRow(),
    linked_user_id: "user-trusted",
    resolved_user_id: "user-trusted",
    handover_user_id: null,
    register_number_preview: "ISSM-REG-ALU-1",
    can_activate: true,
    mapping_note: "This academic mapping applies to this admissions intake.",
    section_id: "sec-alu",
    ...overrides,
  };
}

describe("academics campus fetch and allocation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAcademicAdmin.mockResolvedValue({
      user: { id: "admin-1", institution_id: "inst-1" },
      roles: ["MODULE_ADMIN"],
      moduleRoles: [{ module: "ACADEMICS", role: "MODULE_ADMIN" }],
    });
    resolveActorCampusId.mockResolvedValue(ALU);
    from.mockImplementation((table: string) => {
      if (table === "campuses") return queryChain([{ id: ALU, name: "ALU Campus" }]);
      if (table === "academic_houses") {
        return queryChain([
          {
            id: "house-phoenix",
            code: "PHOENIX",
            name: "Phoenix",
            campus_id: ALU,
            status: "ACTIVE",
          },
          {
            id: "house-must",
            code: "RAPTORS",
            name: "Raptors",
            campus_id: MUST,
            status: "ACTIVE",
          },
        ]);
      }
      if (table === "academic_house_mentor_assignments") {
        return queryChain([
          { house_id: "house-phoenix", faculty_user_id: "mentor-1", status: "ACTIVE" },
        ]);
      }
      if (table === "faculty_profiles") {
        return queryChain([
          { user_id: "mentor-1", full_name: "Mentor Nia" },
          { user_id: "teacher-1", full_name: "Teacher Omar" },
        ]);
      }
      if (table === "sections") {
        return queryChain([{ id: "sec-alu", name: "A", campus_id: ALU }]);
      }
      if (table === "section_class_teacher_assignments") {
        return queryChain([
          { section_id: "sec-alu", faculty_user_id: "teacher-1", status: "ACTIVE" },
        ]);
      }
      return queryChain([]);
    });
  });

  it("lists with the actor campus and drops another campus even if the client asks for it", async () => {
    rpc.mockResolvedValue({
      data: [
        listRow({
          confirmation_id: "must-conf",
          campus_id: MUST,
          student_name: "Must Student",
          total_count: 2,
        }),
        listRow({ total_count: 2 }),
      ],
      error: null,
    });

    const result = await listAcademicsAdmissionsHandovers({
      workspaceStatus: "READY",
      campusId: MUST,
      page: 1,
      pageSize: 20,
    });

    expect(rpc).toHaveBeenCalledWith(
      "academics_list_admission_handovers",
      expect.objectContaining({ p_campus_id: ALU }),
    );
    expect(rpc.mock.calls[0]?.[1]).not.toMatchObject({ p_campus_id: MUST });
    expect(result.items.map((item) => item.confirmationId)).toEqual(["alu-conf"]);
    expect(result.items[0]?.campusId).toBe(ALU);
    expect(result.items[0]?.campusName).toBe("ALU Campus");
    expect(result.items[0]?.awardingUniversityName).toBe("State University");
    expect(result.items[0]?.campusName).not.toBe(result.items[0]?.awardingUniversityName);
  });

  it("denies get of a MUST confirmation for an ALU actor and maps a campus RPC miss to not found", async () => {
    rpc.mockResolvedValueOnce({
      data: [detailRow({ confirmation_id: "must-conf", campus_id: MUST, student_name: "Must Student" })],
      error: null,
    });
    await expect(
      getAcademicsAdmissionsHandover("must-conf", { campusId: MUST }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      safeMessage: "Handover record was not found.",
    });
    expect(rpc).toHaveBeenCalledWith(
      "academics_get_admission_handover",
      expect.objectContaining({
        p_confirmation_id: "must-conf",
        p_campus_id: ALU,
      }),
    );

    rpc.mockResolvedValueOnce({ data: [], error: null });
    await expect(getAcademicsAdmissionsHandover("missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    rpc.mockResolvedValueOnce({ data: null, error: { message: "CAMPUS_MISMATCH" } });
    await expect(getAcademicsAdmissionsHandover("alu-conf")).rejects.toMatchObject({
      code: "NOT_FOUND",
      safeMessage: "Handover record was not found.",
    });
  });

  it("keeps mentor and class teacher as previews for the actor campus", async () => {
    rpc.mockResolvedValue({ data: [detailRow()], error: null });
    const detail = await getAcademicsAdmissionsHandover("alu-conf", { campusId: MUST });
    expect(detail.sectionId).toBe("sec-alu");
    expect(detail.houses).toEqual([
      {
        id: "house-phoenix",
        code: "PHOENIX",
        name: "Phoenix",
        mentorName: "Mentor Nia",
      },
    ]);
    expect(detail.classTeacherName).toBe("Teacher Omar");
    expect(detail).not.toHaveProperty("mentorUserId");
    expect(detail).not.toHaveProperty("classTeacherUserId");
    expect(detail.houses[0]).not.toHaveProperty("facultyUserId");
    expect(detail.campusName).toBe("ALU Campus");
    expect(detail.awardingUniversityName).toBe("State University");
  });

  it("does not offer a section whose campus is not the actor campus", async () => {
    from.mockImplementation((table: string) => {
      if (table === "campuses") return queryChain([{ id: ALU, name: "ALU Campus" }]);
      if (table === "sections") {
        return queryChain([{ id: "sec-must", name: "A", campus_id: MUST }]);
      }
      return queryChain([]);
    });
    rpc.mockResolvedValue({
      data: [detailRow({ section_id: "sec-must", section_name: "A" })],
      error: null,
    });
    const detail = await getAcademicsAdmissionsHandover("alu-conf");
    expect(detail.sectionId).toBeNull();
    expect(detail.classTeacherName).toBeNull();
  });

  it("rejects a caller user id that differs and still activates the trusted admissions user", async () => {
    rpc.mockResolvedValue({ data: [detailRow()], error: null });
    await expect(
      activateAdmissionsStudentForAcademics({
        confirmationId: "alu-conf",
        userId: "caller-user",
        campusId: MUST,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: "Resolved student identity does not match Admissions.",
    });
    expect(provisionAuthUser).not.toHaveBeenCalled();
    expect(rpc.mock.calls.some((call) => call[0] === "academics_finalize_admission_student_handover")).toBe(
      false,
    );

    provisionAuthUser.mockResolvedValue({
      id: "user-trusted",
      email: "alu@example.com",
      reused: true,
      provisioned: false,
    });
    rpc.mockResolvedValueOnce({ data: [detailRow()], error: null });
    rpc.mockResolvedValueOnce({
      data: { id: "handover-1", student_profile_id: "profile-1", status: "COMPLETED" },
      error: null,
    });
    const activated = await activateAdmissionsStudentForAcademics({
      confirmationId: "alu-conf",
      campusId: MUST,
      batchId: "batch-alu",
      semesterId: "sem-alu",
      sectionId: "sec-alu",
      houseId: "house-phoenix",
    });
    expect(activated.studentProfileId).toBe("profile-1");
    expect(provisionAuthUser).toHaveBeenCalledWith(
      expect.objectContaining({ existingUserId: "user-trusted", role: "STUDENT" }),
    );
    expect(rpc).toHaveBeenCalledWith(
      "academics_finalize_admission_student_handover",
      expect.objectContaining({
        p_confirmation_id: "alu-conf",
        p_user_id: "user-trusted",
        p_campus_id: ALU,
        p_batch_id: "batch-alu",
        p_semester_id: "sem-alu",
        p_section_id: "sec-alu",
        p_house_id: "house-phoenix",
      }),
    );
    const finalizeArgs = rpc.mock.calls.find(
      (call) => call[0] === "academics_finalize_admission_student_handover",
    )?.[1] as Record<string, unknown>;
    expect(finalizeArgs.p_section_id).toBe("sec-alu");
  });

  it("uses handover user id before the applicant user id", async () => {
    expect(
      trustedAdmissionUserId({
        resolvedUserId: null,
        handoverUserId: "handover-user",
        linkedUserId: "applicant-user",
      }),
    ).toBe("handover-user");
    rpc.mockResolvedValue({
      data: [
        detailRow({
          resolved_user_id: null,
          handover_user_id: "handover-user",
          linked_user_id: "applicant-user",
        }),
      ],
      error: null,
    });
    await expect(
      activateAdmissionsStudentForAcademics({
        confirmationId: "alu-conf",
        userId: "applicant-user",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: "Resolved student identity does not match Admissions.",
    });
    expect(provisionAuthUser).not.toHaveBeenCalled();
  });

  it("does not finalize when provisioning returns a different user", async () => {
    rpc.mockResolvedValue({ data: [detailRow()], error: null });
    provisionAuthUser.mockResolvedValue({
      id: "second-user",
      email: "alu@example.com",
      reused: false,
      provisioned: true,
    });
    await expect(
      activateAdmissionsStudentForAcademics({
        confirmationId: "alu-conf",
        batchId: "batch-alu",
        semesterId: "sem-alu",
        sectionId: "sec-alu",
        houseId: "house-phoenix",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: "Resolved student identity does not match Admissions.",
    });
    expect(rpc.mock.calls.some((call) => call[0] === "academics_finalize_admission_student_handover")).toBe(
      false,
    );
  });

  it("passes the selected house into finalize and does not assign it in a second call", async () => {
    rpc.mockResolvedValue({ data: [detailRow()], error: null });
    await expect(
      activateAdmissionsStudentForAcademics({
        confirmationId: "alu-conf",
        batchId: "batch-alu",
        semesterId: "sem-alu",
        sectionId: "sec-must",
        houseId: "house-phoenix",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: "Section must belong to the confirmation campus.",
    });

    rpc.mockResolvedValueOnce({ data: [detailRow()], error: null });
    rpc.mockResolvedValueOnce({
      data: { id: "handover-1", student_profile_id: "profile-1", status: "COMPLETED" },
      error: null,
    });
    provisionAuthUser.mockResolvedValue({
      id: "user-trusted",
      email: "alu@example.com",
      reused: true,
      provisioned: false,
    });
    await activateAdmissionsStudentForAcademics({
      confirmationId: "alu-conf",
      batchId: "batch-alu",
      semesterId: "sem-alu",
      sectionId: "sec-alu",
      houseId: "house-phoenix",
    });
    expect(ADMISSION_HANDOVER_HOUSE_ASSIGN_ON_ACTIVATE).toBe(true);
    expect(rpc).toHaveBeenCalledWith(
      "academics_finalize_admission_student_handover",
      expect.objectContaining({ p_house_id: "house-phoenix", p_campus_id: ALU }),
    );
    expect(rpc.mock.calls.some((call) => call[0] === "assign_student_academic_house")).toBe(false);
  });

  it("blocks finalize when the mapping section is not on the confirmation campus", async () => {
    rpc.mockResolvedValue({ data: [detailRow()], error: null });
    const seen = { checks: 0 };
    from.mockImplementation((table: string) => {
      if (table === "campuses") return queryChain([{ id: ALU, name: "ALU Campus" }]);
      if (table === "sections") {
        seen.checks += 1;
        if (seen.checks === 1) {
          return queryChain([{ id: "sec-alu", name: "A", campus_id: ALU }]);
        }
        return queryChain([]);
      }
      return queryChain([]);
    });
    await expect(
      activateAdmissionsStudentForAcademics({
        confirmationId: "alu-conf",
        batchId: "batch-alu",
        semesterId: "sem-alu",
        sectionId: "sec-alu",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      safeMessage: "Section must belong to the confirmation campus.",
    });
    expect(rpc.mock.calls.some((call) => call[0] === "academics_finalize_admission_student_handover")).toBe(
      false,
    );
  });
});

describe("fetch from admissions source contracts", () => {
  const service = readFileSync(
    path.resolve(process.cwd(), "src/server/services/academic-mapping/admissions-handover.ts"),
    "utf8",
  );
  const nav = readFileSync(
    path.resolve(process.cwd(), "src/components/academic/students-section-nav.tsx"),
    "utf8",
  );
  const workspace = readFileSync(
    path.resolve(
      process.cwd(),
      "src/components/academic/academics-admissions-handover-workspace.tsx",
    ),
    "utf8",
  );

  it("keeps one resolved identity and does not insert a second profile or house row", () => {
    expect(service).toContain(
      "detail.resolvedUserId ?? detail.handoverUserId ?? detail.linkedUserId",
    );
    expect(service).toContain("let existingUserId = trustedUserId");
    expect(service).toContain("existingUserId,");
    expect(service).not.toContain('from("student_profiles")');
    expect(service).not.toContain('from("student_house_assignments")');
    expect(service).not.toContain('from("admission_confirmations")');
    expect(service).not.toContain('from("admission_applicants")');
    expect(service).not.toMatch(/rpc\(\s*"assign_student_academic_house"/);
    expect(service).toContain("p_campus_id: actorCampusId");
    expect(service).toContain("p_house_id: houseId");
    expect(academicsSetupStatusLabel("AWAITING_SETUP")).toBe("Awaiting Setup");
    expect(academicsSetupStatusLabel("READY")).toBe("Ready");
    expect(academicsSetupStatusLabel("ACTIVATED")).toBe("Activated");
    expect(academicsSetupStatusLabel("EXCEPTIONS")).toBe("Exception");
  });

  it("labels the students tab List Students and Confirmed Admissions Intake and previews mentor and class teacher", () => {
    expect(nav).toContain("List Students");
    expect(nav).toContain("Confirmed Admissions Intake");
    expect(workspace).toContain("Fetch Confirmed Students");
    expect(nav).toContain("Import Students");
    expect(nav).toContain("Campus Transfers");
    expect(workspace).toContain("Set Up Student");
    expect(workspace).toContain("Awarding university");
    expect(workspace).toContain("House mentor");
    expect(workspace).toContain("Class teacher");
    expect(workspace).toContain("confirmationId: detail.confirmationId");
    const start = workspace.indexOf("function activate");
    const activateBlock = workspace.slice(start, workspace.indexOf("return (", start));
    expect(activateBlock).not.toContain("userId");
    expect(activateBlock).not.toContain("campusId");
    expect(activateBlock).toContain("houseId: selectedHouseId");
    expect(activateBlock).toContain("sectionId");
    expect(activateBlock).toContain("batchId");
    expect(activateBlock).toContain("semesterId");
  });
});
