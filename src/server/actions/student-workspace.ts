"use server";

import { revalidatePath } from "next/cache";
import { isLocalDemoRecordId } from "@/lib/academic/local-demo";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { ADMIN_DOCUMENTS_PATH } from "@/lib/academic/documents-ui";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { getAcademicDocumentSubmissionSignedUrl } from "@/server/services/academic-document-compliance/submissions";
import {
  getAcademicDocumentsService,
  uploadAcademicDocument,
} from "@/server/services/academic-documents/service";
import {
  createInitialEnrolment,
  progressStudentEnrolment,
} from "@/server/services/academic-mapping/enrolments";
import {
  assignAcademicHouseMentor,
  assignSectionClassTeacher,
} from "@/server/services/academic-mapping/campus-setup";
import { assignStudentAcademicHouse } from "@/server/services/academic-mapping/house-and-class-rosters";
import {
  loadStudentCompleteRecord,
  loadStudentEditContext,
  loadStudentFacultyMentoringPreview,
  loadStudentProfileOverview,
  loadStudentProfileSection,
  replaceStudentAcademicDocument,
} from "@/server/services/student-management/student-workspace";
import type { AcademicDocumentUploadInput } from "@/types/academic-documents";
import type {
  StudentCompleteRecord,
  StudentEditContext,
  StudentFacultyMentoringPreview,
  StudentProfileLazySection,
} from "@/types/student-workspace";

export type StudentActionLoadResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string };

export type StudentMutationActionResult =
  | { ok: true; message: string; context?: StudentEditContext }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string>;
      context?: StudentEditContext;
    };

function revalidateStudentRoutes(studentId: string) {
  revalidatePath("/academics/admin/students");
  revalidatePath(`/academics/admin/students/${studentId}`);
  revalidatePath(`/academics/admin/students/${studentId}/academic`);
  revalidatePath(ADMIN_DOCUMENTS_PATH);
}

export async function loadStudentCompleteRecordAction(
  studentId: string,
): Promise<StudentActionLoadResult<StudentCompleteRecord>> {
  try {
    const data = await loadStudentCompleteRecord(studentId);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student profile." };
  }
}

/** Fast modal open path — essential profile only (no attendance/marks/docs/admissions/placements). */
export async function loadStudentProfileOverviewAction(
  studentId: string,
): Promise<StudentActionLoadResult<StudentCompleteRecord>> {
  try {
    const data = await loadStudentProfileOverview(studentId);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student profile." };
  }
}

export async function loadStudentProfileSectionAction(
  studentId: string,
  section: StudentProfileLazySection,
): Promise<StudentActionLoadResult<Partial<StudentCompleteRecord>>> {
  try {
    const data = await loadStudentProfileSection(studentId, section);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student profile section." };
  }
}

export async function loadStudentEditContextAction(
  studentId: string,
): Promise<StudentActionLoadResult<StudentEditContext>> {
  try {
    const data = await loadStudentEditContext(studentId);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message || "Unable to load student editor." };
  }
}

export async function loadStudentFacultyMentoringPreviewAction(input: {
  studentProfileId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
}): Promise<StudentActionLoadResult<StudentFacultyMentoringPreview>> {
  try {
    const data = await loadStudentFacultyMentoringPreview(input);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return {
      ok: false,
      message: safe.message || "Unable to load faculty and mentoring information.",
    };
  }
}

export async function assignStudentHouseFromEditorAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  const studentProfileId = String(formData.get("studentProfileId") ?? "");
  try {
    await requireAcademicAdmin();
    await assignStudentAcademicHouse({
      studentProfileId,
      houseId: String(formData.get("houseId") ?? ""),
      reason: String(formData.get("reason") ?? "") || null,
      clientCampusId: String(formData.get("campusId") ?? "") || null,
    });
    const context = await loadStudentEditContext(studentProfileId);
    revalidateStudentRoutes(studentProfileId);
    return { ok: true, message: "House allocation saved.", context };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Student house allocation from editor failed");
    }
    return {
      ok: false,
      message: safe.message || "Unable to save house allocation.",
      fieldErrors: safe.fieldErrors,
    };
  }
}

/**
 * Canonical Class Teacher (section), House (student), and Mentor (house) saves from
 * the student academic editor. Reports partial success explicitly — never claims full
 * success when only some operations completed.
 */
export async function saveStudentFacultyMentoringAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  const studentProfileId = String(formData.get("studentProfileId") ?? "");
  const campusId = String(formData.get("campusId") ?? "") || null;
  const reason = String(formData.get("reason") ?? "") || "Updated from student academic editor";
  const sectionId = String(formData.get("sectionId") ?? "");
  const classTeacherUserId = String(formData.get("classTeacherUserId") ?? "");
  const houseId = String(formData.get("houseId") ?? "");
  const mentorUserId = String(formData.get("mentorUserId") ?? "");
  const saveClassTeacher = String(formData.get("saveClassTeacher") ?? "") === "1";
  const saveHouse = String(formData.get("saveHouse") ?? "") === "1";
  const saveMentor = String(formData.get("saveMentor") ?? "") === "1";

  const succeeded: string[] = [];
  const failed: string[] = [];

  try {
    await requireAcademicAdmin();

    if (saveClassTeacher) {
      if (!sectionId || !classTeacherUserId) {
        failed.push("Class Teacher: section and faculty are required.");
      } else {
        try {
          await assignSectionClassTeacher({
            sectionId,
            facultyUserId: classTeacherUserId,
            reason,
            clientCampusId: campusId,
          });
          succeeded.push("Class Teacher");
        } catch (error) {
          const safe = toSafeClientError(error);
          failed.push(`Class Teacher: ${safe.message}`);
        }
      }
    }

    if (saveHouse) {
      if (!houseId) {
        failed.push("House: select an eligible house.");
      } else {
        try {
          await assignStudentAcademicHouse({
            studentProfileId,
            houseId,
            reason,
            clientCampusId: campusId,
          });
          succeeded.push("House allocation");
        } catch (error) {
          const safe = toSafeClientError(error);
          failed.push(`House: ${safe.message}`);
        }
      }
    }

    if (saveMentor) {
      const mentorHouseId = houseId || String(formData.get("mentorHouseId") ?? "");
      if (!mentorHouseId || !mentorUserId) {
        failed.push("Mentor: house and faculty are required.");
      } else {
        try {
          await assignAcademicHouseMentor({
            houseId: mentorHouseId,
            facultyUserId: mentorUserId,
            reason,
            clientCampusId: campusId,
          });
          succeeded.push("House Mentor");
        } catch (error) {
          const safe = toSafeClientError(error);
          failed.push(`Mentor: ${safe.message}`);
        }
      }
    }

    if (!saveClassTeacher && !saveHouse && !saveMentor) {
      return { ok: false, message: "No faculty or mentoring changes to save." };
    }

    const context = await loadStudentEditContext(studentProfileId);
    revalidateStudentRoutes(studentProfileId);

    if (failed.length === 0) {
      return {
        ok: true,
        message: `Saved: ${succeeded.join(", ")}.`,
        context,
      };
    }

    if (succeeded.length === 0) {
      return {
        ok: false,
        message: failed.join(" "),
        context,
      };
    }

    return {
      ok: false,
      message: `Partial save. Succeeded: ${succeeded.join(", ")}. Failed: ${failed.join(" ")}`,
      context,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Student faculty mentoring save failed");
    }
    return {
      ok: false,
      message: safe.message || "Unable to save faculty and mentoring information.",
      fieldErrors: safe.fieldErrors,
    };
  }
}

export async function saveStudentAcademicPlacementAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  const studentProfileId = String(formData.get("studentProfileId") ?? "");
  const mode = String(formData.get("mode") ?? "assign");
  const payload = Object.fromEntries(formData.entries());

  try {
    if (mode === "progress") {
      await progressStudentEnrolment(payload);
    } else {
      await createInitialEnrolment(payload);
    }
    revalidateStudentRoutes(studentProfileId);
    const context = await loadStudentEditContext(studentProfileId);
    return {
      ok: true,
      message:
        mode === "progress"
          ? "Academic placement updated and previous enrolment preserved in history."
          : "Academic placement assigned successfully.",
      context,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Save student academic placement failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function uploadStudentDocumentInEditorAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  try {
    await requireAcademicAdmin();
    const studentId = String(formData.get("ownerProfileId") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, message: "Select a PDF, JPEG, or PNG file to upload." };
    }
    const input: AcademicDocumentUploadInput = {
      ownerType: "STUDENT",
      ownerProfileId: studentId,
      category: String(formData.get("category") || "") as AcademicDocumentUploadInput["category"],
      title: String(formData.get("title") || ""),
      description: String(formData.get("description") || "") || null,
      fileName: file.name,
      mimeType: file.type || String(formData.get("mimeType") || ""),
      byteSize: file.size,
    };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await uploadAcademicDocument(input, bytes);
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    revalidateStudentRoutes(studentId);
    const context = await loadStudentEditContext(studentId);
    return { ok: true, message: "Document uploaded successfully.", context };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function replaceStudentDocumentInEditorAction(
  formData: FormData,
): Promise<StudentMutationActionResult> {
  try {
    const studentId = String(formData.get("ownerProfileId") ?? "");
    const previousDocumentId = String(formData.get("previousDocumentId") ?? "");
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, message: "Select a replacement PDF, JPEG, or PNG file." };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    await replaceStudentAcademicDocument({
      studentProfileId: studentId,
      previousDocumentId,
      category: String(formData.get("category") || "") as AcademicDocumentUploadInput["category"],
      title: String(formData.get("title") || ""),
      description: String(formData.get("description") || "") || null,
      fileName: file.name,
      mimeType: file.type || String(formData.get("mimeType") || ""),
      byteSize: file.size,
      bytes,
    });
    revalidateStudentRoutes(studentId);
    const context = await loadStudentEditContext(studentId);
    return { ok: true, message: "Document replaced successfully.", context };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function archiveStudentDocumentInEditorAction(
  studentId: string,
  documentId: string,
): Promise<StudentMutationActionResult> {
  try {
    await requireAcademicAdmin();
    if (isLocalDemoRecordId(documentId)) {
      return { ok: false, message: "Demo rows are display-only." };
    }
    const service = getAcademicDocumentsService();
    const result = await service.archiveDocument("ACADEMIC_ADMIN", documentId);
    if (!result.ok) return { ok: false, message: result.message };
    revalidateStudentRoutes(studentId);
    const context = await loadStudentEditContext(studentId);
    return { ok: true, message: "Document removed from active records.", context };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function getStudentDocumentSignedUrlAction(documentId: string) {
  try {
    await requireAcademicAdmin();
    if (isLocalDemoRecordId(documentId)) {
      return { ok: false as const, message: "Demo rows have no storage file." };
    }
    const service = getAcademicDocumentsService();
    const result = await service.getDownloadUrl("ACADEMIC_ADMIN", documentId);
    if (!result.ok) return { ok: false as const, message: result.message };
    return {
      ok: true as const,
      url: result.data.url,
      expiresInSeconds: result.data.expiresInSeconds,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}

export async function getStudentComplianceSubmissionSignedUrlAction(submissionId: string) {
  try {
    await requireAcademicAdmin();
    const result = await getAcademicDocumentSubmissionSignedUrl("ACADEMIC_ADMIN", submissionId);
    if (!result.ok) return { ok: false as const, message: result.message };
    return {
      ok: true as const,
      url: result.data.url,
      expiresInSeconds: result.data.expiresInSeconds,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}
