"use server";

import { revalidatePath } from "next/cache";
import {
  ADMIN_DOCUMENTS_PATH,
  COORDINATOR_DOCUMENTS_PATH,
  STUDENT_DOCUMENTS_PATH,
} from "@/lib/academic/documents-ui";
import { academicComplianceRequirementUpsertSchema } from "@/lib/validation/academic-document-compliance";
import { requireActiveUser } from "@/server/authz/require-user";
import {
  deactivateAcademicDocumentRequirement,
  upsertAcademicDocumentRequirement,
} from "@/server/services/academic-document-compliance/requirements";
import {
  getAcademicDocumentSubmissionSignedUrl,
  listAcademicDocumentReviewEvents,
  listAcademicDocumentSubmissionVersions,
  transitionAcademicDocumentSubmission,
  uploadAcademicDocumentSubmission,
} from "@/server/services/academic-document-compliance/submissions";
import type {
  AcademicComplianceSubmissionStatus,
  AcademicDocumentAccessRole,
} from "@/types/academic-document-compliance";
import {
  ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES,
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES,
} from "@/types/academic-document-compliance";

function revalidateCompliance() {
  for (const path of [
    ADMIN_DOCUMENTS_PATH,
    COORDINATOR_DOCUMENTS_PATH,
    STUDENT_DOCUMENTS_PATH,
    "/coordinator/documents",
    "/student/documents",
  ]) {
    revalidatePath(path);
  }
}

function roleFromSession(roles: string[]): AcademicDocumentAccessRole {
  if (roles.includes("SUPER_ADMIN") || roles.includes("GLOBAL_SUPER_ADMIN") || roles.includes("MODULE_ADMIN")) {
    return "ACADEMIC_ADMIN";
  }
  if (roles.includes("FACULTY_COORDINATOR")) return "FACULTY_COORDINATOR";
  if (roles.includes("STUDENT")) return "STUDENT";
  if (roles.includes("FACULTY")) return "FACULTY";
  return "FACULTY";
}

function emptyUuid(value: FormDataEntryValue | null) {
  const raw = String(value ?? "").trim();
  return raw || null;
}

export async function upsertAcademicDocumentRequirementAction(formData: FormData) {
  const session = await requireActiveUser();
  const role = roleFromSession(session.roles);
  const mimeRaw = String(formData.get("allowedMimeTypes") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const allowedMimeTypes =
    mimeRaw.length > 0
      ? mimeRaw.filter((mime) =>
          (ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES as readonly string[]).includes(mime),
        )
      : [...ACADEMIC_DOCUMENTS_ALLOWED_MIME_TYPES];

  const parsed = academicComplianceRequirementUpsertSchema.safeParse({
    id: emptyUuid(formData.get("id")),
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? "") || null,
    category: String(formData.get("category") ?? ""),
    requirementLevel: String(formData.get("requirementLevel") ?? ""),
    campusId: emptyUuid(formData.get("campusId")),
    programmeId: emptyUuid(formData.get("programmeId")),
    academicYearId: emptyUuid(formData.get("academicYearId")),
    batchId: emptyUuid(formData.get("batchId")),
    semesterId: emptyUuid(formData.get("semesterId")),
    sectionId: emptyUuid(formData.get("sectionId")),
    studentProfileId: emptyUuid(formData.get("studentProfileId")),
    dueAt: String(formData.get("dueAt") ?? "") || null,
    allowedMimeTypes,
    maxFileSizeBytes: Number(formData.get("maxFileSizeBytes") || ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_BYTES),
    displayOrder: Number(formData.get("displayOrder") || 100),
  });
  if (!parsed.success) {
    return { ok: false as const, message: parsed.error.issues[0]?.message ?? "Invalid requirement." };
  }

  const result = await upsertAcademicDocumentRequirement(role, parsed.data);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateCompliance();
  return { ok: true as const, id: result.data.id };
}

export async function deactivateAcademicDocumentRequirementAction(requirementId: string) {
  const session = await requireActiveUser();
  const role = roleFromSession(session.roles);
  const result = await deactivateAcademicDocumentRequirement(role, requirementId);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateCompliance();
  return { ok: true as const };
}

export async function uploadAcademicDocumentSubmissionAction(formData: FormData) {
  const session = await requireActiveUser();
  const role = roleFromSession(session.roles);
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false as const, message: "A file is required." };
  }
  const requirementId = String(formData.get("requirementId") ?? "");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const lowerName = file.name.toLowerCase();
  const mimeFromName = lowerName.endsWith(".pdf")
    ? "application/pdf"
    : lowerName.endsWith(".png")
      ? "image/png"
      : lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")
        ? "image/jpeg"
        : "";
  const result = await uploadAcademicDocumentSubmission(
    role,
    {
      requirementId,
      fileName: file.name,
      mimeType: file.type || String(formData.get("mimeType") || "") || mimeFromName,
      byteSize: file.size,
    },
    bytes,
    session.user.id,
  );
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateCompliance();
  return { ok: true as const, id: result.data.id, version: result.data.version };
}

export async function transitionAcademicDocumentSubmissionAction(input: {
  submissionId: string;
  toStatus: AcademicComplianceSubmissionStatus;
  reason?: string | null;
  expectedVersion: number;
}) {
  const session = await requireActiveUser();
  const role = roleFromSession(session.roles);
  const result = await transitionAcademicDocumentSubmission(role, {
    submissionId: input.submissionId,
    toStatus: input.toStatus,
    reason: input.reason,
    expectedVersion: input.expectedVersion,
  });
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateCompliance();
  return { ok: true as const, status: result.data.status };
}

export async function getAcademicDocumentSubmissionDownloadUrlAction(submissionId: string) {
  const session = await requireActiveUser();
  const role = roleFromSession(session.roles);
  const result = await getAcademicDocumentSubmissionSignedUrl(role, submissionId);
  if (!result.ok) return { ok: false as const, message: result.message };
  return {
    ok: true as const,
    url: result.data.url,
    expiresInSeconds: result.data.expiresInSeconds,
  };
}

export async function listAcademicDocumentVersionHistoryAction(input: {
  submissionId?: string;
  requirementId?: string;
  studentProfileId?: string;
}) {
  await requireActiveUser();
  try {
    const versions = await listAcademicDocumentSubmissionVersions(input);
    const events = await listAcademicDocumentReviewEvents(versions.map((row) => row.id));
    return { ok: true as const, versions, events };
  } catch {
    return { ok: false as const, message: "Version history could not be loaded." };
  }
}
