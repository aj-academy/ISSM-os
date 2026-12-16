import "server-only";

import { randomUUID } from "node:crypto";
import {
  mapAcademicComplianceDbError,
  type AcademicComplianceMutationResult,
} from "@/lib/academic/document-compliance-db-errors";
import type {
  ComplianceChecklistQuery,
  ComplianceQueueQuery,
  ComplianceTrackerQuery,
} from "@/lib/academic/document-compliance-query";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import {
  buildAcademicComplianceStoragePath,
  validateAcademicComplianceTransition,
  validateAcademicComplianceUploadInput,
} from "@/lib/validation/academic-document-compliance";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { maybeNotifyAcademicUsers } from "@/server/services/notifications/academics-notify";
import {
  ACADEMIC_DOCUMENTS_BUCKET,
  ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS,
  canReviewAcademicComplianceSubmissions,
  canUploadAcademicComplianceSubmissions,
  canViewAcademicComplianceChecklist,
  canViewAcademicComplianceTracker,
  canResubmitComplianceDocument,
  deriveChecklistStatus,
  type AcademicComplianceChecklistItem,
  type AcademicComplianceQueueRow,
  type AcademicComplianceSubmissionUploadInput,
  type AcademicComplianceTrackerRow,
  type AcademicComplianceTransitionInput,
  type AcademicDocumentAccessRole,
  type AcademicDocumentAllowedMime,
  type AcademicDocumentReviewEvent,
  type AcademicDocumentSubmission,
} from "@/types/academic-document-compliance";

type SubmissionRow = {
  id: string;
  institution_id: string;
  requirement_id: string;
  student_profile_id: string;
  version: number;
  is_current: boolean;
  status: string;
  storage_path: string;
  original_file_name: string;
  mime_type: string;
  file_size_bytes: number;
  review_reason: string | null;
  uploaded_by: string;
  uploaded_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type ReviewEventRow = {
  id: string;
  institution_id: string;
  submission_id: string;
  from_status: string | null;
  to_status: string;
  reason: string | null;
  actor_user_id: string;
  actor_role: string | null;
  created_at: string;
};

const SUBMISSION_SELECT =
  "id, institution_id, requirement_id, student_profile_id, version, is_current, status, storage_path, original_file_name, mime_type, file_size_bytes, review_reason, uploaded_by, uploaded_at, reviewed_by, reviewed_at, created_at, updated_at";

export function toSubmission(row: SubmissionRow): AcademicDocumentSubmission {
  return {
    id: row.id,
    institutionId: row.institution_id,
    requirementId: row.requirement_id,
    studentProfileId: row.student_profile_id,
    version: Number(row.version),
    isCurrent: Boolean(row.is_current),
    status: row.status as AcademicDocumentSubmission["status"],
    storagePath: row.storage_path,
    originalFileName: row.original_file_name,
    mimeType: row.mime_type as AcademicDocumentAllowedMime,
    fileSizeBytes: Number(row.file_size_bytes),
    reviewReason: row.review_reason,
    uploadedBy: row.uploaded_by,
    uploadedAt: row.uploaded_at,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toReviewEvent(row: ReviewEventRow): AcademicDocumentReviewEvent {
  return {
    id: row.id,
    institutionId: row.institution_id,
    submissionId: row.submission_id,
    fromStatus: row.from_status as AcademicDocumentReviewEvent["fromStatus"],
    toStatus: row.to_status as AcademicDocumentReviewEvent["toStatus"],
    reason: row.reason,
    actorUserId: row.actor_user_id,
    actorRole: row.actor_role,
    createdAt: row.created_at,
  };
}

async function resolveInstitutionId(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
) {
  const { data, error } = await supabase.rpc("current_app_user_institution_id");
  if (error || !data) return null;
  return String(data);
}

async function resolveSelfStudentProfileId(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  userId: string,
) {
  const { data } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.id ? String(data.id) : null;
}

export async function uploadAcademicDocumentSubmission(
  role: AcademicDocumentAccessRole,
  input: AcademicComplianceSubmissionUploadInput,
  fileBytes: Uint8Array,
  actorUserId: string,
): Promise<AcademicComplianceMutationResult<AcademicDocumentSubmission>> {
  if (!canUploadAcademicComplianceSubmissions(role)) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "You do not have permission to upload compliance documents.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: requirement, error: reqError } = await supabase
    .from("academic_document_requirements")
    .select(
      "id, status, allowed_mime_types, max_file_size_bytes, title",
    )
    .eq("id", input.requirementId)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (reqError) return mapAcademicComplianceDbError(reqError);
  if (!requirement) {
    return {
      ok: false,
      code: "COMPLIANCE_NOT_FOUND",
      message: "This requirement is not available for upload.",
    };
  }

  const issues = validateAcademicComplianceUploadInput(input, {
    allowedMimeTypes: (requirement.allowed_mime_types ?? []) as AcademicDocumentAllowedMime[],
    maxFileSizeBytes: Number(requirement.max_file_size_bytes),
  });
  if (issues.length > 0) {
    return {
      ok: false,
      code: "COMPLIANCE_VALIDATION",
      message: issues[0]?.message ?? "Upload input is invalid.",
    };
  }
  if (fileBytes.byteLength !== input.byteSize) {
    return {
      ok: false,
      code: "COMPLIANCE_VALIDATION",
      message: "Uploaded file size does not match the declared size.",
    };
  }

  const studentProfileId =
    role === "STUDENT"
      ? await resolveSelfStudentProfileId(supabase, actorUserId)
      : null;
  if (role === "STUDENT" && !studentProfileId) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "Student profile is required to upload compliance documents.",
    };
  }

  // Block replace while current is under review / verified.
  if (studentProfileId) {
    const { data: current } = await supabase
      .from("academic_document_submissions")
      .select("id, status, version")
      .eq("requirement_id", input.requirementId)
      .eq("student_profile_id", studentProfileId)
      .eq("is_current", true)
      .maybeSingle();
    if (current?.status === "UNDER_REVIEW" || current?.status === "UPLOADED") {
      return {
        ok: false,
        code: "COMPLIANCE_CONFLICT",
        message: "A submission is already pending review for this requirement.",
      };
    }
    if (current?.status === "VERIFIED") {
      return {
        ok: false,
        code: "COMPLIANCE_VALIDATION",
        message: "This requirement is already verified.",
      };
    }
  }

  const institutionId = await resolveInstitutionId(supabase);
  if (!institutionId) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "You do not have permission to perform this compliance action.",
    };
  }

  const { data: latest } = studentProfileId
    ? await supabase
        .from("academic_document_submissions")
        .select("version")
        .eq("requirement_id", input.requirementId)
        .eq("student_profile_id", studentProfileId)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle()
    : { data: null };

  const nextVersion = Number(latest?.version ?? 0) + 1;
  const submissionId = randomUUID();
  const storagePath = buildAcademicComplianceStoragePath({
    institutionId,
    requirementId: input.requirementId,
    studentProfileId: studentProfileId ?? "unknown",
    submissionId,
    version: nextVersion,
    fileName: input.fileName,
  });

  const uploaded = await supabase.storage.from(ACADEMIC_DOCUMENTS_BUCKET).upload(storagePath, fileBytes, {
    contentType: input.mimeType,
    upsert: false,
  });
  if (uploaded.error) {
    return {
      ok: false,
      code: "COMPLIANCE_VALIDATION",
      message: "File could not be stored. Check type, size, and permissions.",
    };
  }

  /**
   * RPC args (exact order per contract):
   * p_id, p_requirement_id, p_storage_path, p_original_file_name, p_mime_type, p_file_size_bytes
   * Student ownership is resolved inside the SECURITY DEFINER RPC.
   */
  const { data, error } = await supabase.rpc("register_academic_document_submission", {
    p_id: submissionId,
    p_requirement_id: input.requirementId,
    p_storage_path: storagePath,
    p_original_file_name: input.fileName,
    p_mime_type: input.mimeType,
    p_file_size_bytes: input.byteSize,
  });

  if (error) {
    await supabase.storage.from(ACADEMIC_DOCUMENTS_BUCKET).remove([storagePath]).catch(() => undefined);
    return mapAcademicComplianceDbError(error);
  }

  const submission = toSubmission(data as SubmissionRow);
  await maybeNotifyAcademicUsers({
    eventKey: "DOCUMENT_SUBMITTED",
    sourceEntityId: submission.id,
    metadata: { version: submission.version },
  });
  return { ok: true, data: submission };
}

export async function transitionAcademicDocumentSubmission(
  role: AcademicDocumentAccessRole,
  input: AcademicComplianceTransitionInput,
): Promise<AcademicComplianceMutationResult<AcademicDocumentSubmission>> {
  if (!canReviewAcademicComplianceSubmissions(role)) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "You do not have permission to review compliance submissions.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: existing, error: loadError } = await supabase
    .from("academic_document_submissions")
    .select("id, status, version")
    .eq("id", input.submissionId)
    .maybeSingle();
  if (loadError) return mapAcademicComplianceDbError(loadError);
  if (!existing) {
    return {
      ok: false,
      code: "COMPLIANCE_NOT_FOUND",
      message: "This submission could not be found.",
    };
  }

  const issues = validateAcademicComplianceTransition(
    input,
    existing.status as AcademicDocumentSubmission["status"],
  );
  if (issues.length > 0) {
    return {
      ok: false,
      code: "COMPLIANCE_VALIDATION",
      message: issues[0]?.message ?? "Transition is invalid.",
    };
  }
  if (Number(existing.version) !== input.expectedVersion) {
    return {
      ok: false,
      code: "COMPLIANCE_CONFLICT",
      message: "This submission changed. Refresh and try again.",
    };
  }

  /**
   * RPC args (exact order per contract):
   * p_submission_id, p_to_status, p_reason, p_expected_version
   */
  const { data, error } = await supabase.rpc("transition_academic_document_submission", {
    p_submission_id: input.submissionId,
    p_to_status: input.toStatus,
    p_reason: input.reason?.trim() || null,
    p_expected_version: input.expectedVersion,
  });
  if (error) return mapAcademicComplianceDbError(error);
  const submission = toSubmission(data as SubmissionRow);
  if (input.toStatus === "VERIFIED") {
    await maybeNotifyAcademicUsers({
      eventKey: "DOCUMENT_VERIFIED",
      sourceEntityId: submission.id,
      metadata: { version: submission.version },
    });
  } else if (input.toStatus === "REJECTED" || input.toStatus === "CORRECTION_REQUIRED") {
    await maybeNotifyAcademicUsers({
      eventKey: "DOCUMENT_REJECTED",
      sourceEntityId: submission.id,
      metadata: { version: submission.version, status: input.toStatus },
    });
  }
  return { ok: true, data: submission };
}

export async function getAcademicDocumentSubmissionSignedUrl(
  role: AcademicDocumentAccessRole,
  submissionId: string,
): Promise<AcademicComplianceMutationResult<{ url: string; expiresInSeconds: number }>> {
  if (!canReviewAcademicComplianceSubmissions(role) && !canViewAcademicComplianceChecklist(role)) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "You do not have permission to download this submission.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_document_submissions")
    .select("storage_path")
    .eq("id", submissionId)
    .maybeSingle();
  if (error) return mapAcademicComplianceDbError(error);
  if (!data?.storage_path) {
    return {
      ok: false,
      code: "COMPLIANCE_NOT_FOUND",
      message: "This submission could not be found.",
    };
  }

  const signed = await supabase.storage
    .from(ACADEMIC_DOCUMENTS_BUCKET)
    .createSignedUrl(String(data.storage_path), ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS);
  if (signed.error || !signed.data?.signedUrl) {
    return {
      ok: false,
      code: "COMPLIANCE_FORBIDDEN",
      message: "Download is not available for this submission.",
    };
  }
  return {
    ok: true,
    data: {
      url: signed.data.signedUrl,
      expiresInSeconds: ACADEMIC_DOCUMENTS_SIGNED_URL_TTL_SECONDS,
    },
  };
}

export async function listAcademicDocumentSubmissionVersions(
  submissionOrRequirement: { submissionId?: string; requirementId?: string; studentProfileId?: string },
): Promise<AcademicDocumentSubmission[]> {
  const supabase = await createAuthenticatedServerClient();
  let builder = supabase
    .from("academic_document_submissions")
    .select(SUBMISSION_SELECT)
    .order("version", { ascending: false });

  if (submissionOrRequirement.submissionId) {
    const { data: anchor } = await supabase
      .from("academic_document_submissions")
      .select("requirement_id, student_profile_id")
      .eq("id", submissionOrRequirement.submissionId)
      .maybeSingle();
    if (!anchor) return [];
    builder = builder
      .eq("requirement_id", anchor.requirement_id)
      .eq("student_profile_id", anchor.student_profile_id);
  } else if (submissionOrRequirement.requirementId && submissionOrRequirement.studentProfileId) {
    builder = builder
      .eq("requirement_id", submissionOrRequirement.requirementId)
      .eq("student_profile_id", submissionOrRequirement.studentProfileId);
  } else {
    return [];
  }

  const { data, error } = await builder;
  if (error) throw new AppError("INTERNAL_ERROR", "Version history could not be loaded.");
  return (data ?? []).map((row) => toSubmission(row as SubmissionRow));
}

export async function listAcademicDocumentReviewEvents(
  submissionIds: string | string[],
): Promise<AcademicDocumentReviewEvent[]> {
  const ids = (Array.isArray(submissionIds) ? submissionIds : [submissionIds])
    .map((id) => String(id ?? "").trim())
    .filter(Boolean);
  if (ids.length === 0) return [];

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_document_review_events")
    .select(
      "id, institution_id, submission_id, from_status, to_status, reason, actor_user_id, actor_role, created_at",
    )
    .in("submission_id", ids)
    .order("created_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR", "Review history could not be loaded.");
  return (data ?? []).map((row) => toReviewEvent(row as ReviewEventRow));
}

export type ListQueueResult = {
  items: AcademicComplianceQueueRow[];
  total: number;
  persistence: "READY" | "NOT_CONFIGURED";
  message: string | null;
};

export async function listAcademicDocumentVerificationQueue(
  role: AcademicDocumentAccessRole,
  query: ComplianceQueueQuery,
): Promise<ListQueueResult> {
  if (!canReviewAcademicComplianceSubmissions(role)) {
    throw new AppError("FORBIDDEN", "You do not have permission to view the verification queue.");
  }
  if (!isPublicSupabaseConfigured()) {
    return {
      items: [],
      total: 0,
      persistence: "NOT_CONFIGURED",
      message: "Document compliance is unavailable until Supabase is configured.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const page = Math.max(1, query.page);
  const pageSize = Math.max(1, Math.min(100, query.pageSize || DEFAULT_PAGE_SIZE));
  const from = (page - 1) * pageSize;

  let builder = supabase
    .from("academic_document_submissions")
    .select(SUBMISSION_SELECT, { count: "exact" })
    .eq("is_current", true)
    .order("uploaded_at", { ascending: true })
    .range(from, from + pageSize - 1);

  if (query.status === "ALL") {
    builder = builder.in("status", ["UPLOADED", "UNDER_REVIEW"]);
  } else {
    builder = builder.eq("status", query.status);
  }

  const { data, error, count } = await builder;
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Verification queue could not be loaded.", {
      cause: error.message,
    });
  }

  const rows = (data ?? []) as SubmissionRow[];
  const requirementIds = [...new Set(rows.map((row) => row.requirement_id))];
  const studentIds = [...new Set(rows.map((row) => row.student_profile_id))];

  const [{ data: requirements }, { data: students }] = await Promise.all([
    requirementIds.length
      ? supabase
          .from("academic_document_requirements")
          .select("id, title, campus_id, section_id")
          .in("id", requirementIds)
      : Promise.resolve({ data: [] as Array<{ id: string; title: string; campus_id: string | null; section_id: string | null }> }),
    studentIds.length
      ? supabase
          .from("student_profiles")
          .select("id, full_name, register_number")
          .in("id", studentIds)
      : Promise.resolve({
          data: [] as Array<{ id: string; full_name: string; register_number: string | null }>,
        }),
  ]);

  const requirementById = new Map(
    (requirements ?? []).map((row) => [String(row.id), row]),
  );
  const studentById = new Map((students ?? []).map((row) => [String(row.id), row]));

  const q = query.q.trim().toLowerCase();
  const items: AcademicComplianceQueueRow[] = [];
  for (const row of rows) {
    const requirement = requirementById.get(row.requirement_id);
    const student = studentById.get(row.student_profile_id);
    if (!requirement || !student) continue;
    if (query.campusId && requirement.campus_id !== query.campusId) continue;
    if (query.sectionId && requirement.section_id !== query.sectionId) continue;
    const hay = `${student.full_name} ${student.register_number ?? ""} ${requirement.title}`.toLowerCase();
    if (q && !hay.includes(q)) continue;
    items.push({
      submissionId: row.id,
      requirementId: row.requirement_id,
      requirementTitle: String(requirement.title),
      studentProfileId: row.student_profile_id,
      studentName: String(student.full_name),
      registerNumber: (student.register_number as string | null) ?? null,
      programmeLabel: null,
      sectionLabel: null,
      campusLabel: null,
      status: row.status as AcademicComplianceQueueRow["status"],
      version: Number(row.version),
      uploadedAt: row.uploaded_at,
      originalFileName: row.original_file_name,
    });
  }

  return {
    items,
    total: q || query.campusId || query.sectionId ? items.length : (count ?? items.length),
    persistence: "READY",
    message: null,
  };
}

export type ListTrackerResult = {
  items: AcademicComplianceTrackerRow[];
  total: number;
  persistence: "READY" | "NOT_CONFIGURED";
  message: string | null;
};

export async function listAcademicDocumentComplianceTracker(
  role: AcademicDocumentAccessRole,
  query: ComplianceTrackerQuery,
): Promise<ListTrackerResult> {
  if (!canViewAcademicComplianceTracker(role)) {
    throw new AppError("FORBIDDEN", "You do not have permission to view the compliance tracker.");
  }
  if (!isPublicSupabaseConfigured()) {
    return {
      items: [],
      total: 0,
      persistence: "NOT_CONFIGURED",
      message: "Document compliance is unavailable until Supabase is configured.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const page = Math.max(1, query.page);
  const pageSize = Math.max(1, Math.min(100, query.pageSize || DEFAULT_PAGE_SIZE));
  const from = (page - 1) * pageSize;

  let builder = supabase
    .from("academic_document_submissions")
    .select(SUBMISSION_SELECT, { count: "exact" })
    .eq("is_current", true)
    .order("uploaded_at", { ascending: false })
    .range(from, from + pageSize - 1);

  if (query.status !== "ALL" && query.status !== "MISSING") {
    builder = builder.eq("status", query.status);
  }
  if (query.requirementId) builder = builder.eq("requirement_id", query.requirementId);

  const { data, error, count } = await builder;
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Compliance tracker could not be loaded.", {
      cause: error.message,
    });
  }

  const rows = (data ?? []) as SubmissionRow[];
  const requirementIds = [...new Set(rows.map((row) => row.requirement_id))];
  const studentIds = [...new Set(rows.map((row) => row.student_profile_id))];
  const [{ data: requirements }, { data: students }] = await Promise.all([
    requirementIds.length
      ? supabase
          .from("academic_document_requirements")
          .select("id, title, requirement_level, category, due_at, campus_id, section_id, status")
          .in("id", requirementIds)
          .eq("status", "ACTIVE")
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    studentIds.length
      ? supabase.from("student_profiles").select("id, full_name, register_number").in("id", studentIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);
  const requirementById = new Map((requirements ?? []).map((row) => [String(row.id), row]));
  const studentById = new Map((students ?? []).map((row) => [String(row.id), row]));

  const now = new Date();
  const q = query.q.trim().toLowerCase();
  let items: AcademicComplianceTrackerRow[] = [];
  for (const row of rows) {
    const requirement = requirementById.get(row.requirement_id);
    const student = studentById.get(row.student_profile_id);
    if (!requirement || !student) continue;
    if (query.campusId && requirement.campus_id !== query.campusId) continue;
    if (query.sectionId && requirement.section_id !== query.sectionId) continue;
    const dueAt = (requirement.due_at as string | null) ?? null;
    const overdue =
      Boolean(dueAt) &&
      new Date(String(dueAt)).getTime() < now.getTime() &&
      row.status !== "VERIFIED";
    const item: AcademicComplianceTrackerRow = {
      requirementId: row.requirement_id,
      requirementTitle: String(requirement.title),
      requirementLevel: requirement.requirement_level as AcademicComplianceTrackerRow["requirementLevel"],
      category: requirement.category as AcademicComplianceTrackerRow["category"],
      dueAt,
      studentProfileId: row.student_profile_id,
      studentName: String(student.full_name),
      registerNumber: (student.register_number as string | null) ?? null,
      programmeLabel: null,
      sectionLabel: null,
      campusLabel: null,
      submissionId: row.id,
      version: Number(row.version),
      status: row.status as AcademicComplianceTrackerRow["status"],
      overdue,
      lastReviewedAt: row.reviewed_at,
      reviewReason: row.review_reason,
    };
    const hay = `${item.studentName} ${item.registerNumber ?? ""} ${item.requirementTitle}`.toLowerCase();
    if (q && !hay.includes(q)) continue;
    items.push(item);
  }

  if (query.overdue === "1") items = items.filter((row) => row.overdue);
  if (query.overdue === "0") items = items.filter((row) => !row.overdue);

  return {
    items,
    total: q || query.overdue !== "ALL" ? items.length : (count ?? items.length),
    persistence: "READY",
    message: null,
  };
}

export type ListChecklistResult = {
  items: AcademicComplianceChecklistItem[];
  total: number;
  persistence: "READY" | "NOT_CONFIGURED";
  message: string | null;
};

export async function listStudentComplianceChecklist(
  role: AcademicDocumentAccessRole,
  actorUserId: string,
  query: ComplianceChecklistQuery,
): Promise<ListChecklistResult> {
  if (!canViewAcademicComplianceChecklist(role)) {
    throw new AppError("FORBIDDEN", "You do not have permission to view the compliance checklist.");
  }
  if (!isPublicSupabaseConfigured()) {
    return {
      items: [],
      total: 0,
      persistence: "NOT_CONFIGURED",
      message: "Document compliance is unavailable until Supabase is configured.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const studentProfileId = await resolveSelfStudentProfileId(supabase, actorUserId);
  if (!studentProfileId) {
    return {
      items: [],
      total: 0,
      persistence: "READY",
      message: "No student profile is linked to your account.",
    };
  }

  const { data: requirements, error: reqError } = await supabase
    .from("academic_document_requirements")
    .select(
      "id, title, description, category, requirement_level, due_at, allowed_mime_types, max_file_size_bytes, status, display_order",
    )
    .eq("status", "ACTIVE")
    .order("display_order", { ascending: true });
  if (reqError) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Compliance checklist could not be loaded.",
      { cause: reqError.message },
    );
  }

  const { data: submissions, error: subError } = await supabase
    .from("academic_document_submissions")
    .select(SUBMISSION_SELECT)
    .eq("student_profile_id", studentProfileId)
    .eq("is_current", true);
  if (subError) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Compliance checklist could not be loaded.",
      { cause: subError.message },
    );
  }

  const byRequirement = new Map(
    (submissions ?? []).map((row) => [String((row as SubmissionRow).requirement_id), row as SubmissionRow]),
  );
  const now = new Date();
  const q = query.q.trim().toLowerCase();

  let items: AcademicComplianceChecklistItem[] = (requirements ?? []).map((req) => {
    const submission = byRequirement.get(String(req.id)) ?? null;
    const submissionStatus = submission
      ? (submission.status as AcademicComplianceChecklistItem["submissionStatus"])
      : null;
    const checklistStatus = deriveChecklistStatus({
      submissionStatus,
      dueAt: req.due_at,
      now,
    });
    return {
      requirementId: String(req.id),
      title: String(req.title),
      description: (req.description as string | null) ?? null,
      category: req.category as AcademicComplianceChecklistItem["category"],
      requirementLevel: req.requirement_level as AcademicComplianceChecklistItem["requirementLevel"],
      dueAt: (req.due_at as string | null) ?? null,
      allowedMimeTypes: (req.allowed_mime_types ?? []) as AcademicDocumentAllowedMime[],
      maxFileSizeBytes: Number(req.max_file_size_bytes),
      checklistStatus,
      submissionId: submission?.id ?? null,
      version: submission ? Number(submission.version) : null,
      submissionStatus,
      reviewReason: submission?.review_reason ?? null,
      canUpload: canResubmitComplianceDocument(checklistStatus),
    };
  });

  if (query.level !== "ALL") {
    items = items.filter((row) => row.requirementLevel === query.level);
  }
  if (query.checklistStatus !== "ALL") {
    items = items.filter((row) => row.checklistStatus === query.checklistStatus);
  }
  if (q) {
    items = items.filter((row) => {
      const hay = `${row.title} ${row.description ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }

  const total = items.length;
  const page = Math.max(1, query.page);
  const pageSize = Math.max(1, Math.min(100, query.pageSize || DEFAULT_PAGE_SIZE));
  const start = (page - 1) * pageSize;
  items = items.slice(start, start + pageSize);

  return {
    items,
    total,
    persistence: "READY",
    message: null,
  };
}
