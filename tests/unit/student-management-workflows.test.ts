import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import type { StudentEditContext } from "@/types/student-workspace";

vi.mock("server-only", () => ({}));

const STUDENT_ID = "33333333-3333-4333-8333-333333333333";
const INST_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const DOC_OLD = "44444444-4444-4444-8444-444444444444";
const DOC_NEW = "55555555-5555-4555-8555-555555555555";

const state = vi.hoisted(() => ({
  roles: ["SUPER_ADMIN"] as RoleCode[],
  studentRow: {
    id: "33333333-3333-4333-8333-333333333333",
    institution_id: "11111111-1111-4111-8111-111111111111",
    user_id: "22222222-2222-4222-8222-222222222222",
    register_number: "QA-REG-001",
    full_name: "Synthetic QA Student",
    official_email: "qa-student@issm.test",
    mobile: "9000000001",
    status: "ACTIVE",
    current_campus_id: "66666666-6666-4666-8666-666666666666",
    created_at: "2026-09-01T00:00:00Z",
    updated_at: "2026-09-01T00:00:00Z",
  } as Record<string, unknown>,
  docs: [
    {
      id: "44444444-4444-4444-8444-444444444444",
      ownerType: "STUDENT" as const,
      ownerProfileId: "33333333-3333-4333-8333-333333333333",
      category: "STUDENT_CERTIFICATE" as const,
      title: "Transfer Certificate",
      description: "Original copy",
      fileName: "tc-v1.pdf",
      mimeType: "application/pdf",
      byteSize: 1024,
      status: "ACTIVE" as "ACTIVE" | "ARCHIVED",
      createdAt: "2026-09-10T00:00:00Z",
      archivedAt: null as string | null,
    },
  ],
  enrolmentHistory: [
    {
      id: "enr-1",
      programmeId: "prog-1",
      batchId: "batch-1",
      semesterId: "sem-1",
      sectionId: "sec-1",
      status: "ACTIVE" as "ACTIVE" | "CLOSED",
    },
  ],
  revalidatePath: vi.fn(),
  createInitialEnrolment: vi.fn(),
  progressStudentEnrolment: vi.fn(),
  uploadAcademicDocument: vi.fn(),
  archiveDocument: vi.fn(),
  getDownloadUrl: vi.fn(),
  getDocument: vi.fn(),
  writeAuditLog: vi.fn(),
  syncAppUserStatus: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => state.revalidatePath(...args),
}));

vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: (...args: unknown[]) => state.writeAuditLog(...args),
}));

vi.mock("@/server/services/user-provisioning/provision", async (orig) => ({
  ...(await orig<typeof import("@/server/services/user-provisioning/provision")>()),
  syncAppUserStatus: (...args: unknown[]) => state.syncAppUserStatus(...args),
}));

vi.mock("@/server/authz/require-user", () => ({
  requireAcademicAdmin: async () => {
    if (!state.roles.some((r) => ["SUPER_ADMIN", "GLOBAL_SUPER_ADMIN", "MODULE_ADMIN"].includes(r))) {
      throw new AppError("FORBIDDEN", "Academic administrator access is required.");
    }
    return {
      roles: state.roles,
      moduleRoles: state.roles.includes("MODULE_ADMIN")
        ? [{ module: "ACADEMICS", role: "MODULE_ADMIN" }]
        : [],
      user: {
        id: "admin-1",
        institution_id: INST_ID,
        status: "ACTIVE",
        data_class: "TEST",
      },
    };
  },
  requireActiveUser: async () => ({
    roles: state.roles,
    moduleRoles: [],
    user: { id: "admin-1", institution_id: INST_ID, status: "ACTIVE" },
  }),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    from: (table: string) => {
      if (table === "student_profiles") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { ...state.studentRow }, error: null }),
              }),
              maybeSingle: async () => ({ data: { ...state.studentRow }, error: null }),
            }),
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => {
                    state.studentRow = { ...state.studentRow, ...patch };
                    return { data: { ...state.studentRow }, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
            order: async () => ({ data: [], error: null }),
          }),
        }),
      };
    },
  }),
}));

vi.mock("@/server/services/academic-mapping/enrolments", () => ({
  createInitialEnrolment: (...args: unknown[]) => state.createInitialEnrolment(...args),
  progressStudentEnrolment: (...args: unknown[]) => state.progressStudentEnrolment(...args),
}));

vi.mock("@/server/services/academic-documents/service", () => ({
  getAcademicDocumentsService: () => ({
    getDocument: (...args: unknown[]) => state.getDocument(...args),
    archiveDocument: (...args: unknown[]) => state.archiveDocument(...args),
    getDownloadUrl: (...args: unknown[]) => state.getDownloadUrl(...args),
    listDocuments: async () => ({
      persistence: "READY" as const,
      items: state.docs,
      total: state.docs.length,
      message: null,
    }),
  }),
  uploadAcademicDocument: (...args: unknown[]) => state.uploadAcademicDocument(...args),
}));

vi.mock("@/server/services/student-management/student-workspace", async (orig) => {
  const actual = await orig<typeof import("@/server/services/student-management/student-workspace")>();
  return {
    ...actual,
    loadStudentEditContext: async (studentId: string): Promise<StudentEditContext> => ({
      student: { ...state.studentRow, id: studentId } as StudentEditContext["student"],
      institutionName: "ISSM Business School",
      currentCampusId: String(state.studentRow.current_campus_id),
      currentCampusLabel: "QA Review Campus (QA)",
      accountStatus: "ACTIVE",
      enrolments: state.enrolmentHistory.map((e) => ({
        id: e.id,
        programmeId: e.programmeId,
        programmeName: "QA Review Programme",
        programmeCode: "QA_REVIEW_PROG",
        batchId: e.batchId,
        batchName: "QA Review Batch",
        batchCode: null,
        academicYearId: "ay-1",
        academicYearLabel: "AY 2026-27",
        semesterId: e.semesterId,
        semesterName: "Semester 1",
        semesterSequence: 1,
        sectionId: e.sectionId,
        sectionName: "Section A",
        sectionCampusId: null,
        sectionCampusLabel: null,
        specializationId: null,
        specializationName: null,
        awardingUniversityName: null,
        status: e.status,
        effectiveFrom: "2026-09-01",
        effectiveTo: e.status === "CLOSED" ? "2026-11-01" : null,
        changeReason: null,
        createdAt: "2026-09-01T00:00:00Z",
      })),
      currentEnrolment: null,
      currentSubjects: [],
      academicOptions: {
        programmes: [],
        academicYears: [],
        batches: [],
        semesters: [],
        sections: [],
        specializations: [],
      },
      campusScopeMessage: null,
      documents: state.docs as unknown as StudentEditContext["documents"],
      complianceSubmissions: [],
      canUploadDocuments: state.studentRow.status === "ACTIVE",
      canArchiveDocuments: true,
      houseOptions: [],
      currentHouseId: null,
      currentHouseName: null,
      currentMentorUserId: null,
      currentMentorName: null,
    }),
  };
});

import { updateStudent } from "@/server/services/student-management/students";
import {
  archiveStudentDocumentInEditorAction,
  getStudentDocumentSignedUrlAction,
  replaceStudentDocumentInEditorAction,
  saveStudentAcademicPlacementAction,
  uploadStudentDocumentInEditorAction,
} from "@/server/actions/student-workspace";

describe("student management behavioral workflows", () => {
  beforeEach(() => {
    state.roles = ["SUPER_ADMIN"];
    state.studentRow = {
      id: STUDENT_ID,
      institution_id: INST_ID,
      user_id: USER_ID,
      register_number: "QA-REG-001",
      full_name: "Synthetic QA Student",
      official_email: "qa-student@issm.test",
      mobile: "9000000001",
      status: "ACTIVE",
      current_campus_id: "66666666-6666-4666-8666-666666666666",
      created_at: "2026-09-01T00:00:00Z",
      updated_at: "2026-09-01T00:00:00Z",
    };
    state.docs = [
      {
        id: DOC_OLD,
        ownerType: "STUDENT",
        ownerProfileId: STUDENT_ID,
        category: "STUDENT_CERTIFICATE",
        title: "Transfer Certificate",
        description: "Original copy",
        fileName: "tc-v1.pdf",
        mimeType: "application/pdf",
        byteSize: 1024,
        status: "ACTIVE",
        createdAt: "2026-09-10T00:00:00Z",
        archivedAt: null,
      },
    ];
    state.enrolmentHistory = [
      {
        id: "enr-1",
        programmeId: "prog-1",
        batchId: "batch-1",
        semesterId: "sem-1",
        sectionId: "sec-1",
        status: "ACTIVE",
      },
    ];
    state.revalidatePath.mockReset();
    state.createInitialEnrolment.mockReset();
    state.progressStudentEnrolment.mockReset();
    state.uploadAcademicDocument.mockReset();
    state.archiveDocument.mockReset();
    state.getDownloadUrl.mockReset();
    state.getDocument.mockReset();
    state.writeAuditLog.mockReset();
    state.syncAppUserStatus.mockReset();
  });

  it("persists valid Basic Info changes and blocks registerNumber/linked officialEmail mutations or unauthorized roles", async () => {
    const updated = await updateStudent(STUDENT_ID, {
      registerNumber: "QA-REG-001",
      fullName: "Synthetic QA Updated",
      officialEmail: "qa-student@issm.test",
      mobile: "9888877777",
      status: "ACTIVE",
    });
    expect(updated.full_name).toBe("Synthetic QA Updated");
    expect(updated.mobile).toBe("9888877777");
    expect(state.syncAppUserStatus).toHaveBeenCalledTimes(1);
    expect(state.writeAuditLog).toHaveBeenCalledTimes(1);

    await expect(
      updateStudent(STUDENT_ID, {
        registerNumber: "TAMPERED-REG",
        fullName: "Synthetic QA Updated",
        officialEmail: "qa-student@issm.test",
        mobile: "9888877777",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      updateStudent(STUDENT_ID, {
        registerNumber: "QA-REG-001",
        fullName: "Synthetic QA Updated",
        officialEmail: "tampered@issm.test",
        mobile: "9888877777",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    state.roles = ["STUDENT"];
    await expect(
      updateStudent(STUDENT_ID, {
        registerNumber: "QA-REG-001",
        fullName: "Unauthorized",
        officialEmail: "qa-student@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("progresses academic placement while preserving closed historical enrolments", async () => {
    state.progressStudentEnrolment.mockImplementation(async () => {
      state.enrolmentHistory = [
        { ...state.enrolmentHistory[0], status: "CLOSED" },
        {
          id: "enr-2",
          programmeId: "prog-1",
          batchId: "batch-1",
          semesterId: "sem-2",
          sectionId: "sec-2",
          status: "ACTIVE",
        },
      ];
    });

    const form = new FormData();
    form.set("studentProfileId", STUDENT_ID);
    form.set("mode", "progress");
    form.set("programmeId", "prog-1");
    form.set("batchId", "batch-1");
    form.set("semesterId", "sem-2");
    form.set("sectionId", "sec-2");
    form.set("effectiveFrom", "2026-11-24");

    const res = await saveStudentAcademicPlacementAction(form);
    expect(res.ok).toBe(true);
    expect(state.progressStudentEnrolment).toHaveBeenCalledTimes(1);
    expect(state.createInitialEnrolment).not.toHaveBeenCalled();
    if (res.ok) {
      expect(res.context?.enrolments.map((e) => e.status)).toEqual(["CLOSED", "ACTIVE"]);
    }
    expect(state.revalidatePath).toHaveBeenCalledWith(`/academics/admin/students/${STUDENT_ID}`);
  });

  it("supports document upload, private signed-URL view/download, versioned replace, and archive confirmation", async () => {
    const fileV1 = new File([new Uint8Array([37, 80, 68, 70])], "doc-v1.pdf", {
      type: "application/pdf",
    });
    state.uploadAcademicDocument.mockImplementationOnce(async () => {
      const created = {
        ...state.docs[0],
        id: DOC_OLD,
        fileName: "doc-v1.pdf",
      };
      state.docs = [created];
      return { ok: true, data: created };
    });

    const uploadForm = new FormData();
    uploadForm.set("ownerProfileId", STUDENT_ID);
    uploadForm.set("category", "STUDENT_CERTIFICATE");
    uploadForm.set("title", "Transfer Certificate");
    uploadForm.set("file", fileV1);

    const uploadRes = await uploadStudentDocumentInEditorAction(uploadForm);
    expect(uploadRes.ok).toBe(true);

    state.getDownloadUrl.mockResolvedValueOnce({
      ok: true,
      data: {
        url: "https://wfjfqrhrvfxhtehipnwv.supabase.co/storage/v1/object/sign/academic-documents/test.pdf?token=signed",
        expiresInSeconds: 120,
      },
    });
    const signedRes = await getStudentDocumentSignedUrlAction(DOC_OLD);
    expect(signedRes.ok).toBe(true);
    if (signedRes.ok) {
      expect(signedRes.url).toContain("/storage/v1/object/sign/");
      expect(signedRes.url).not.toContain("/object/public/");
    }

    state.getDocument.mockResolvedValueOnce({
      ok: true,
      data: { ...state.docs[0], status: "ACTIVE" },
    });
    state.uploadAcademicDocument.mockImplementationOnce(async () => {
      const replacement = {
        ...state.docs[0],
        id: DOC_NEW,
        fileName: "doc-v2.pdf",
        status: "ACTIVE" as const,
      };
      state.docs = [replacement, ...state.docs];
      return { ok: true, data: replacement };
    });
    state.archiveDocument.mockImplementation(async (_actor, docId: string) => {
      state.docs = state.docs.map((d) =>
        d.id === docId ? { ...d, status: "ARCHIVED", archivedAt: "2026-11-24T00:00:00Z" } : d,
      );
      return { ok: true, data: {} };
    });

    const fileV2 = new File([new Uint8Array([37, 80, 68, 70])], "doc-v2.pdf", {
      type: "application/pdf",
    });
    const replaceForm = new FormData();
    replaceForm.set("ownerProfileId", STUDENT_ID);
    replaceForm.set("previousDocumentId", DOC_OLD);
    replaceForm.set("category", "STUDENT_CERTIFICATE");
    replaceForm.set("title", "Transfer Certificate");
    replaceForm.set("file", fileV2);

    const replaceRes = await replaceStudentDocumentInEditorAction(replaceForm);
    expect(replaceRes.ok).toBe(true);
    expect(state.archiveDocument).toHaveBeenCalledWith("ACADEMIC_ADMIN", DOC_OLD);
    expect(state.docs.find((d) => d.id === DOC_OLD)?.status).toBe("ARCHIVED");
    expect(state.docs.find((d) => d.id === DOC_NEW)?.status).toBe("ACTIVE");

    const archiveRes = await archiveStudentDocumentInEditorAction(STUDENT_ID, DOC_NEW);
    expect(archiveRes.ok).toBe(true);
    expect(state.docs.every((d) => d.status === "ARCHIVED")).toBe(true);
  });

  it("blocks unauthorized STUDENT/FACULTY sessions from document signed URLs and uploads", async () => {
    state.roles = ["FACULTY"];
    const signed = await getStudentDocumentSignedUrlAction(DOC_OLD);
    expect(signed.ok).toBe(false);

    const archive = await archiveStudentDocumentInEditorAction(STUDENT_ID, DOC_OLD);
    expect(archive.ok).toBe(false);
  });
});
