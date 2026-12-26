import "server-only";

import { randomBytes, randomUUID } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { mapAnswersToIntakeFields } from "@/lib/admissions/application-form-mapping";
import {
  sanitizeAdmissionFileName,
  validateAdmissionUpload,
} from "@/lib/admissions/document-file-policy";
import {
  FORM_DOCUMENT_MAPPING_PREFIX,
  FORM_UPLOAD_ALLOWED_MIME_TYPES,
  FORM_UPLOAD_MAX_FILES,
  FORM_UPLOAD_MAX_FILE_MB,
  FORM_UPLOAD_MAX_TOTAL_BYTES,
  buildFormUploadStoragePath,
  documentTypeCodeFromMappingKey,
  isFormUploadAnswer,
  isUploadedFileLike,
  stripFilesFromAnswers,
  type FormUploadAnswer,
} from "@/lib/admissions/form-upload-policy";
import {
  PUBLIC_FORM_RATE_LIMIT,
  PUBLIC_FORM_RATE_WINDOW_SECONDS,
  publicFormRateBucketKey,
} from "@/lib/admissions/rate-limit-helpers";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsApplicationsWriter, requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { processAdmissionApplicationIntake } from "@/server/services/admissions/application-intake";
import { consumeAdmissionApiRateLimit } from "@/server/services/admissions/rate-limit";
import { ADMISSION_DOCUMENTS_BUCKET } from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function requireServiceRole() {
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function mapWriteError(error: { message?: string; code?: string } | null, conflict: string) {
  if (error?.code === "23505") throw new AppError("CONFLICT", conflict);
  logger.error("Admissions form mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

export type AdmissionFormType = "APPLICATION" | "ENQUIRY" | "CUSTOM";
export type AdmissionFormStatus = "DRAFT" | "PUBLISHED" | "UNPUBLISHED" | "ARCHIVED";
export type AdmissionFormVersionStatus = "DRAFT" | "PUBLISHED" | "SUPERSEDED";

export type AdmissionFormQuestionType =
  | "SHORT_TEXT"
  | "LONG_TEXT"
  | "EMAIL"
  | "PHONE"
  | "NUMBER"
  | "DATE"
  | "DROPDOWN"
  | "RADIO"
  | "CHECKBOX"
  | "MULTI_SELECT"
  | "DECLARATION"
  | "FILE_UPLOAD";

export type AdmissionFormListItem = {
  id: string;
  institution_id: string;
  code: string;
  title: string;
  description: string | null;
  form_type: AdmissionFormType;
  status: AdmissionFormStatus;
  published_version_id: string | null;
  created_at: string;
  updated_at: string;
  submissionCount?: number;
};

export type AdmissionFormQuestion = {
  id?: string;
  question_key: string;
  label: string;
  description?: string | null;
  placeholder?: string | null;
  question_type: AdmissionFormQuestionType;
  required?: boolean;
  options?: unknown[];
  validation?: Record<string, unknown>;
  mapping_key?: string | null;
  sort_order?: number;
};

export type AdmissionFormVersion = {
  id: string;
  form_id: string;
  version_number: number;
  status: AdmissionFormVersionStatus;
  published_at: string | null;
  created_at: string;
};

export type AdmissionFormPublicLink = {
  id: string;
  form_id: string;
  slug: string;
  is_active: boolean;
  created_at: string;
};

export type AdmissionFormDetail = AdmissionFormListItem & {
  draftVersion: AdmissionFormVersion | null;
  publishedVersion: AdmissionFormVersion | null;
  draftQuestions: AdmissionFormQuestion[];
  publishedQuestions: AdmissionFormQuestion[];
  publicLink: AdmissionFormPublicLink | null;
};

export type AdmissionFormSubmissionResult = {
  submissionId: string;
  formType: AdmissionFormType;
  intakeOutcome?: string | null;
  applicationId?: string | null;
  applicationNumber?: string | null;
  applicantId?: string | null;
};

export type PublicAdmissionFormPayload = {
  form: Pick<
    AdmissionFormListItem,
    "id" | "institution_id" | "code" | "title" | "description" | "form_type" | "status"
  >;
  versionId: string;
  questions: AdmissionFormQuestion[];
};

function slugifyCode(code: string) {
  return code
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function mintSlug(code: string) {
  const base = slugifyCode(code) || "form";
  return `${base}-${randomBytes(4).toString("hex")}`;
}

function mapQuestionRow(row: Record<string, unknown>): AdmissionFormQuestion {
  return {
    id: row.id as string,
    question_key: row.question_key as string,
    label: row.label as string,
    description: (row.description as string | null) ?? null,
    placeholder: (row.placeholder as string | null) ?? null,
    question_type: row.question_type as AdmissionFormQuestionType,
    required: Boolean(row.required),
    options: (row.options as unknown[]) ?? [],
    validation: (row.validation as Record<string, unknown>) ?? {},
    mapping_key: (row.mapping_key as string | null) ?? null,
    sort_order: Number(row.sort_order ?? 0),
  };
}

async function getDraftVersionRow(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  formId: string,
) {
  const { data, error } = await supabase
    .from("admission_form_versions")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("form_id", formId)
    .eq("status", "DRAFT")
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return data;
}

async function loadQuestionsForVersion(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  versionId: string,
) {
  const { data, error } = await supabase
    .from("admission_form_questions")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("form_version_id", versionId)
    .order("sort_order")
    .order("created_at");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>));
}

async function copyQuestionsToVersion(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  fromVersionId: string,
  toVersionId: string,
) {
  const questions = await loadQuestionsForVersion(supabase, institutionId, fromVersionId);
  if (questions.length === 0) return;
  const { error } = await supabase.from("admission_form_questions").insert(
    questions.map((q, index) => ({
      institution_id: institutionId,
      form_version_id: toVersionId,
      question_key: q.question_key,
      label: q.label,
      description: q.description ?? null,
      placeholder: q.placeholder ?? null,
      question_type: q.question_type,
      required: q.required ?? false,
      options: q.options ?? [],
      validation: q.validation ?? {},
      mapping_key: q.mapping_key ?? null,
      sort_order: q.sort_order ?? index,
    })),
  );
  if (error) mapWriteError(error, "Unable to copy form questions.");
}

async function resolveOfferingId(
  service: ReturnType<typeof createServiceRoleClient>,
  institutionId: string,
  offeringId: string | null,
  programmeCode: string | null,
): Promise<string | null> {
  if (offeringId) {
    const { data } = await service
      .from("admission_program_offerings")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("id", offeringId)
      .eq("status", "OPEN")
      .maybeSingle();
    return (data?.id as string) ?? null;
  }
  if (!programmeCode) return null;
  const { data: programme } = await service
    .from("programmes")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("code", programmeCode)
    .maybeSingle();
  if (!programme?.id) return null;
  const { data: offering } = await service
    .from("admission_program_offerings")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("programme_id", programme.id)
    .eq("status", "OPEN")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (offering?.id as string) ?? null;
}

function normalizeAnswerValue(value: unknown): { value_text: string | null; value_json: unknown | null } {
  if (value === null || value === undefined) {
    return { value_text: null, value_json: null };
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return { value_text: String(value), value_json: null };
  }
  return { value_text: null, value_json: value };
}

export async function listForms(): Promise<AdmissionFormListItem[]> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_forms")
    .select(
      "id, institution_id, code, title, description, form_type, status, published_version_id, created_at, updated_at",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .order("updated_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  const rows = (data ?? []) as AdmissionFormListItem[];
  const ids = rows.map((row) => row.id);
  const counts = new Map<string, number>();
  if (ids.length > 0) {
    const { data: submissions, error: submissionError } = await supabase
      .from("admission_form_submissions")
      .select("form_id")
      .eq("institution_id", ctx.session.user.institution_id)
      .in("form_id", ids);
    if (submissionError) throw new AppError("INTERNAL_ERROR");
    for (const submission of submissions ?? []) {
      const formId = submission.form_id as string;
      counts.set(formId, (counts.get(formId) ?? 0) + 1);
    }
  }
  return rows.map((row) => ({ ...row, submissionCount: counts.get(row.id) ?? 0 }));
}

export async function getFormDetail(formId: string): Promise<AdmissionFormDetail> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: form, error } = await supabase
    .from("admission_forms")
    .select("*")
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!form) throw new AppError("NOT_FOUND", "Form was not found.");

  const { data: versions } = await supabase
    .from("admission_form_versions")
    .select("*")
    .eq("form_id", formId)
    .eq("institution_id", institutionId)
    .order("version_number", { ascending: false });

  const draftVersion =
    (versions ?? []).find((v) => v.status === "DRAFT") ?? null;
  const publishedVersion =
    (versions ?? []).find((v) => v.id === form.published_version_id) ??
    (versions ?? []).find((v) => v.status === "PUBLISHED") ??
    null;

  const { data: link } = await supabase
    .from("admission_form_public_links")
    .select("*")
    .eq("form_id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  const draftQuestions = draftVersion
    ? await loadQuestionsForVersion(supabase, institutionId, draftVersion.id as string)
    : [];
  const publishedQuestions = publishedVersion
    ? await loadQuestionsForVersion(supabase, institutionId, publishedVersion.id as string)
    : [];

  return {
    ...(form as AdmissionFormListItem),
    draftVersion: draftVersion as AdmissionFormVersion | null,
    publishedVersion: publishedVersion as AdmissionFormVersion | null,
    draftQuestions,
    publishedQuestions,
    publicLink: (link as AdmissionFormPublicLink | null) ?? null,
  };
}

export async function createForm(
  input: {
    code: string;
    title: string;
    description?: string | null;
    formType?: AdmissionFormType;
  },
  clientInstitutionId: string,
): Promise<AdmissionFormListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const code = input.code.trim();
  const title = input.title.trim();
  if (!code || !title) {
    throw new AppError("VALIDATION_ERROR", "Code and title are required.");
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: form, error } = await supabase
    .from("admission_forms")
    .insert({
      institution_id: institutionId,
      code,
      title,
      description: input.description?.trim() || null,
      form_type: input.formType ?? "APPLICATION",
      status: "DRAFT",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "A form with this code already exists.");

  const { data: version, error: versionError } = await supabase
    .from("admission_form_versions")
    .insert({
      institution_id: institutionId,
      form_id: form!.id,
      version_number: 1,
      status: "DRAFT",
      created_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (versionError || !version) {
    throw new AppError("INTERNAL_ERROR", "Unable to create form draft version.");
  }

  return form as AdmissionFormListItem;
}

export async function updateFormDraft(
  input: {
    id: string;
    code?: string;
    title?: string;
    description?: string | null;
    formType?: AdmissionFormType;
  },
  clientInstitutionId: string,
): Promise<AdmissionFormListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: existing } = await supabase
    .from("admission_forms")
    .select("*")
    .eq("id", input.id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Form was not found.");
  if (existing.status === "ARCHIVED") {
    throw new AppError("CONFLICT", "Archived forms cannot be edited.");
  }

  const patch: Record<string, unknown> = { updated_by: ctx.session.user.id };
  if (input.code !== undefined) patch.code = input.code.trim();
  if (input.title !== undefined) patch.title = input.title.trim();
  if (input.description !== undefined) patch.description = input.description?.trim() || null;
  if (input.formType !== undefined) patch.form_type = input.formType;

  const { data: row, error } = await supabase
    .from("admission_forms")
    .update(patch)
    .eq("id", input.id)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error) mapWriteError(error, "A form with this code already exists.");
  return row as AdmissionFormListItem;
}

async function nextUniqueFormCode(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  requested: string,
) {
  const base = requested.trim();
  if (!base) throw new AppError("VALIDATION_ERROR", "Code and title are required.");
  const { data, error } = await supabase
    .from("admission_forms")
    .select("code")
    .eq("institution_id", institutionId);
  if (error) throw new AppError("INTERNAL_ERROR");
  const taken = new Set((data ?? []).map((row) => String(row.code).trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let suffix = 2; suffix < 50; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  throw new AppError("CONFLICT", "A form with this code already exists.");
}

export async function duplicateForm(
  formId: string,
  input: { code: string; title?: string },
  clientInstitutionId: string,
): Promise<AdmissionFormListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const detail = await getFormDetail(formId);
  const sourceQuestions =
    detail.draftQuestions.length > 0 ? detail.draftQuestions : detail.publishedQuestions;

  const codeClient = await createAuthenticatedServerClient();
  const code = await nextUniqueFormCode(codeClient, institutionId, input.code);
  const created = await createForm(
    {
      code,
      title: input.title?.trim() || `${detail.title} (copy)`,
      description: detail.description,
      formType: detail.form_type,
    },
    clientInstitutionId,
  );

  const supabase = await createAuthenticatedServerClient();
  const draft = await getDraftVersionRow(supabase, institutionId, created.id);
  if (draft && sourceQuestions.length > 0) {
    const { error } = await supabase.from("admission_form_questions").insert(
      sourceQuestions.map((q, index) => ({
        institution_id: institutionId,
        form_version_id: draft.id,
        question_key: q.question_key,
        label: q.label,
        description: q.description ?? null,
        placeholder: q.placeholder ?? null,
        question_type: q.question_type,
        required: q.required ?? false,
        options: q.options ?? [],
        validation: q.validation ?? {},
        mapping_key: q.mapping_key ?? null,
        sort_order: q.sort_order ?? index,
      })),
    );
    if (error) mapWriteError(error, "Unable to duplicate form questions.");
  }

  return created;
}

export async function saveFormQuestions(
  formId: string,
  questions: AdmissionFormQuestion[],
  clientInstitutionId: string,
): Promise<AdmissionFormQuestion[]> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: form } = await supabase
    .from("admission_forms")
    .select("id, status")
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!form) throw new AppError("NOT_FOUND", "Form was not found.");
  if (form.status === "ARCHIVED") {
    throw new AppError("CONFLICT", "Archived forms cannot be edited.");
  }

  const draft = await getDraftVersionRow(supabase, institutionId, formId);
  if (!draft) throw new AppError("CONFLICT", "Form has no draft version.");

  const keys = new Set<string>();
  for (const q of questions) {
    const key = q.question_key.trim();
    if (!key || !q.label.trim()) {
      throw new AppError("VALIDATION_ERROR", "Each question needs a key and label.");
    }
    if (keys.has(key)) {
      throw new AppError("VALIDATION_ERROR", `Duplicate question key: ${key}`);
    }
    keys.add(key);
    const documentCode = documentTypeCodeFromMappingKey(q.mapping_key);
    if (q.question_type === "FILE_UPLOAD") {
      if (q.mapping_key?.trim() && !documentCode) {
        throw new AppError(
          "VALIDATION_ERROR",
          `File upload "${q.label.trim()}" can only link to a document type code.`,
        );
      }
    } else if (q.mapping_key?.trim().toUpperCase().startsWith(FORM_DOCUMENT_MAPPING_PREFIX)) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Only file upload questions can link to a document type ("${q.label.trim()}").`,
      );
    }
  }

  const { error: deleteError } = await supabase
    .from("admission_form_questions")
    .delete()
    .eq("institution_id", institutionId)
    .eq("form_version_id", draft.id);
  if (deleteError) throw new AppError("INTERNAL_ERROR");

  if (questions.length === 0) return [];

  const { data: inserted, error } = await supabase
    .from("admission_form_questions")
    .insert(
      questions.map((q, index) => ({
        institution_id: institutionId,
        form_version_id: draft.id,
        question_key: q.question_key.trim(),
        label: q.label.trim(),
        description: q.description?.trim() || null,
        placeholder: q.placeholder?.trim() || null,
        question_type: q.question_type,
        required: q.required ?? false,
        options: q.options ?? [],
        validation: q.validation ?? {},
        mapping_key: q.mapping_key?.trim() || null,
        sort_order: q.sort_order ?? index,
      })),
    )
    .select("*");
  if (error) mapWriteError(error, "Unable to save form questions.");
  return (inserted ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>));
}

export async function publishForm(formId: string, clientInstitutionId: string): Promise<AdmissionFormListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: form } = await supabase
    .from("admission_forms")
    .select("*")
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!form) throw new AppError("NOT_FOUND", "Form was not found.");
  if (form.status === "ARCHIVED") {
    throw new AppError("CONFLICT", "Archived forms cannot be published.");
  }

  const draft = await getDraftVersionRow(supabase, institutionId, formId);
  if (!draft) throw new AppError("CONFLICT", "Form has no draft version to publish.");

  const draftQuestions = await loadQuestionsForVersion(supabase, institutionId, draft.id as string);
  if (draftQuestions.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Add at least one question before publishing.");
  }

  const now = new Date().toISOString();
  await supabase
    .from("admission_form_versions")
    .update({ status: "SUPERSEDED" })
    .eq("form_id", formId)
    .eq("institution_id", institutionId)
    .eq("status", "PUBLISHED");

  const { data: publishedVersion, error: publishError } = await supabase
    .from("admission_form_versions")
    .update({ status: "PUBLISHED", published_at: now })
    .eq("id", draft.id)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT")
    .select("*")
    .single();
  if (publishError || !publishedVersion) {
    throw new AppError("CONFLICT", "Unable to publish form — draft may have changed.");
  }

  const nextVersionNumber = Number(draft.version_number) + 1;
  const { data: nextDraft, error: nextDraftError } = await supabase
    .from("admission_form_versions")
    .insert({
      institution_id: institutionId,
      form_id: formId,
      version_number: nextVersionNumber,
      status: "DRAFT",
      created_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (nextDraftError || !nextDraft) {
    throw new AppError("INTERNAL_ERROR", "Published form but failed to open next draft.");
  }

  await copyQuestionsToVersion(
    supabase,
    institutionId,
    publishedVersion.id as string,
    nextDraft.id as string,
  );

  const { data: row, error } = await supabase
    .from("admission_forms")
    .update({
      status: "PUBLISHED",
      published_version_id: publishedVersion.id,
      updated_by: ctx.session.user.id,
    })
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");

  await ensurePublicLink(formId);
  return row as AdmissionFormListItem;
}

export async function unpublishForm(formId: string, clientInstitutionId: string): Promise<AdmissionFormListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: row, error } = await supabase
    .from("admission_forms")
    .update({ status: "UNPUBLISHED", updated_by: ctx.session.user.id })
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .neq("status", "ARCHIVED")
    .select("*")
    .single();
  if (error || !row) throw new AppError("NOT_FOUND", "Form was not found.");

  await supabase
    .from("admission_form_public_links")
    .update({ is_active: false })
    .eq("form_id", formId)
    .eq("institution_id", institutionId);

  return row as AdmissionFormListItem;
}

export async function restoreForm(formId: string, clientInstitutionId: string): Promise<AdmissionFormListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data: current, error: loadError } = await supabase
    .from("admission_forms")
    .select("id, status, published_version_id")
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (loadError) throw new AppError("INTERNAL_ERROR");
  if (!current || current.status !== "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Only an archived form can be restored.");
  }
  const nextStatus = current.published_version_id ? "UNPUBLISHED" : "DRAFT";
  const { data: row, error } = await supabase
    .from("admission_forms")
    .update({ status: nextStatus, updated_by: ctx.session.user.id })
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .eq("status", "ARCHIVED")
    .select("*")
    .single();
  if (error || !row) throw new AppError("NOT_FOUND", "Form was not found.");
  return row as AdmissionFormListItem;
}

/**
 * Permanent delete is allowed only for an unpublished form with zero submissions.
 * Child versions and questions are removed with the authenticated client.
 * Submissions stay restricted by the database foreign key.
 */
export async function deleteUnusedForm(formId: string, clientInstitutionId: string): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: form, error: formError } = await supabase
    .from("admission_forms")
    .select("id, status, code, title")
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (formError) throw new AppError("INTERNAL_ERROR");
  if (!form) throw new AppError("NOT_FOUND", "Form was not found.");
  if (form.status === "PUBLISHED") {
    throw new AppError("VALIDATION_ERROR", "Unpublish this form before deleting it.");
  }

  const { count, error: countError } = await supabase
    .from("admission_form_submissions")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("form_id", formId);
  if (countError) throw new AppError("INTERNAL_ERROR");
  if ((count ?? 0) > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This form has submissions. Archive it instead of deleting it.",
    );
  }

  // Authenticated grants are select/insert/update on forms and versions.
  // DELETE is not granted, and versions restrict form deletion. Do not mutate.
  throw new AppError(
    "VALIDATION_ERROR",
    "Permanent delete is not available. Archive this form instead. No records were changed.",
  );
}

export async function archiveForm(formId: string, clientInstitutionId: string): Promise<AdmissionFormListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: row, error } = await supabase
    .from("admission_forms")
    .update({ status: "ARCHIVED", updated_by: ctx.session.user.id })
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error || !row) throw new AppError("NOT_FOUND", "Form was not found.");

  await supabase
    .from("admission_form_public_links")
    .update({ is_active: false })
    .eq("form_id", formId)
    .eq("institution_id", institutionId);

  return row as AdmissionFormListItem;
}

export async function ensurePublicLink(formId: string): Promise<AdmissionFormPublicLink> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: existing } = await supabase
    .from("admission_form_public_links")
    .select("*")
    .eq("form_id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (existing) {
    if (!existing.is_active) {
      const { data: reactivated, error } = await supabase
        .from("admission_form_public_links")
        .update({ is_active: true })
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error) throw new AppError("INTERNAL_ERROR");
      return reactivated as AdmissionFormPublicLink;
    }
    return existing as AdmissionFormPublicLink;
  }

  const { data: form } = await supabase
    .from("admission_forms")
    .select("code")
    .eq("id", formId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!form) throw new AppError("NOT_FOUND", "Form was not found.");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slug = mintSlug(form.code as string);
    const { data: row, error } = await supabase
      .from("admission_form_public_links")
      .insert({
        institution_id: institutionId,
        form_id: formId,
        slug,
        is_active: true,
      })
      .select("*")
      .single();
    if (!error && row) return row as AdmissionFormPublicLink;
    if (error?.code !== "23505") mapWriteError(error, "Unable to create public link.");
  }
  throw new AppError("INTERNAL_ERROR", "Unable to generate a unique public link.");
}

export async function getPublicFormBySlug(slug: string): Promise<PublicAdmissionFormPayload | null> {
  requireConfigured();
  requireServiceRole();
  const service = createServiceRoleClient();
  const normalized = slug.trim().toLowerCase();

  const { data: link } = await service
    .from("admission_form_public_links")
    .select("form_id, institution_id, is_active")
    .ilike("slug", normalized)
    .maybeSingle();
  if (!link?.is_active) return null;

  const { data: form } = await service
    .from("admission_forms")
    .select("id, institution_id, code, title, description, form_type, status, published_version_id")
    .eq("id", link.form_id)
    .eq("institution_id", link.institution_id)
    .maybeSingle();
  if (!form || form.status !== "PUBLISHED" || !form.published_version_id) return null;

  const { data: questionRows } = await service
    .from("admission_form_questions")
    .select("*")
    .eq("institution_id", link.institution_id)
    .eq("form_version_id", form.published_version_id)
    .order("sort_order")
    .order("created_at");

  return {
    form: {
      id: form.id as string,
      institution_id: form.institution_id as string,
      code: form.code as string,
      title: form.title as string,
      description: (form.description as string | null) ?? null,
      form_type: form.form_type as AdmissionFormType,
      status: form.status as AdmissionFormStatus,
    },
    versionId: form.published_version_id as string,
    questions: (questionRows ?? []).map((row) => mapQuestionRow(row as Record<string, unknown>)),
  };
}

type PreparedFormUpload = {
  question: AdmissionFormQuestion;
  fileName: string;
  mime: string;
  buffer: ArrayBuffer;
};

function pickUploadedFile(raw: unknown): File | null {
  const candidate = Array.isArray(raw) ? raw.find(isUploadedFileLike) : raw;
  if (!isUploadedFileLike(candidate)) return null;
  // An empty file input submits a zero-byte, unnamed file.
  if (candidate.size === 0 && !candidate.name) return null;
  return candidate;
}

async function removeFormUploadObjects(
  service: ReturnType<typeof createServiceRoleClient>,
  paths: string[],
) {
  if (paths.length === 0) return;
  try {
    await service.storage.from(ADMISSION_DOCUMENTS_BUCKET).remove(paths);
  } catch (error) {
    logger.error("Failed to clean orphaned form upload objects", {
      count: paths.length,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/**
 * Links public-form uploads to `admission_application_documents` when the
 * question's mapping_key is `DOCUMENT:<document type code>`. Best effort: the
 * form answer attachment (staff-openable) remains the source of truth.
 */
async function linkFormUploadsToApplicationDocuments(input: {
  service: ReturnType<typeof createServiceRoleClient>;
  institutionId: string;
  applicationId: string;
  submissionId: string;
  uploads: Array<{ question: AdmissionFormQuestion; answer: FormUploadAnswer }>;
}) {
  const { service, institutionId, applicationId } = input;
  const { data: application } = await service
    .from("admission_applications")
    .select("id, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) return;

  for (const upload of input.uploads) {
    const code = documentTypeCodeFromMappingKey(upload.question.mapping_key);
    if (!code) continue;
    try {
      const { data: docType } = await service
        .from("admission_document_types")
        .select("id, status, allowed_mime_types, max_file_size_mb")
        .eq("institution_id", institutionId)
        .ilike("code", code)
        .eq("status", "ACTIVE")
        .maybeSingle();
      if (!docType) continue;
      const allowedMimes = (docType.allowed_mime_types as string[] | null) ?? [];
      if (allowedMimes.length > 0 && !allowedMimes.includes(upload.answer.mime_type)) continue;
      const maxMb = Number(docType.max_file_size_mb ?? 0);
      if (maxMb > 0 && upload.answer.file_size_bytes > maxMb * 1024 * 1024) continue;

      const { data: current } = await service
        .from("admission_application_documents")
        .select("id, version, document_status")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .eq("document_type_id", docType.id)
        .eq("is_current", true)
        .maybeSingle();
      // Never replace a verified/under-review document from an anonymous form.
      if (current && current.document_status !== "REJECTED" && current.document_status !== "UPLOADED") {
        continue;
      }

      const { data: requirement } = await service
        .from("admission_document_requirements")
        .select("id")
        .eq("institution_id", institutionId)
        .eq("admission_program_offering_id", application.admission_program_offering_id)
        .eq("document_type_id", docType.id)
        .eq("status", "ACTIVE")
        .maybeSingle();

      if (current) {
        const { error: demoteError } = await service
          .from("admission_application_documents")
          .update({ is_current: false })
          .eq("id", current.id)
          .eq("institution_id", institutionId)
          .eq("is_current", true);
        if (demoteError) continue;
      }

      const { data: row, error: insertError } = await service
        .from("admission_application_documents")
        .insert({
          institution_id: institutionId,
          application_id: applicationId,
          document_type_id: docType.id,
          document_requirement_id: requirement?.id ?? null,
          storage_bucket: upload.answer.storage_bucket,
          storage_path: upload.answer.storage_path,
          original_file_name: upload.answer.original_file_name,
          mime_type: upload.answer.mime_type,
          file_size_bytes: upload.answer.file_size_bytes,
          document_status: "UPLOADED",
          version: current ? Number(current.version) + 1 : 1,
          is_current: true,
          submitted_at: new Date().toISOString(),
          submitted_by: null,
        })
        .select("id")
        .single();
      if (insertError || !row) {
        if (current) {
          await service
            .from("admission_application_documents")
            .update({ is_current: true })
            .eq("id", current.id)
            .eq("institution_id", institutionId);
        }
        continue;
      }

      await service.from("admission_document_verification_events").insert({
        institution_id: institutionId,
        application_document_id: row.id,
        from_status: null,
        to_status: "UPLOADED",
        reason: "Submitted via public application form",
        remarks: null,
        performed_by: null,
      });

      await service
        .from("admission_form_answers")
        .update({
          value_json: {
            ...upload.answer,
            application_document_id: row.id,
            document_type_id: docType.id,
          } satisfies FormUploadAnswer,
        })
        .eq("institution_id", institutionId)
        .eq("submission_id", input.submissionId)
        .eq("question_key", upload.question.question_key);
    } catch (error) {
      logger.warn("Form upload could not be linked to an application document", {
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  }
}

export async function submitPublicForm(input: {
  slug: string;
  answers: Record<string, unknown>;
  /** Coarse client hint (e.g. forwarded IP) used only to bucket rate limiting. */
  clientIp?: string | null;
}): Promise<AdmissionFormSubmissionResult> {
  requireConfigured();
  requireServiceRole();

  const allowed = await consumeAdmissionApiRateLimit({
    bucketKey: publicFormRateBucketKey(input.slug, input.clientIp ?? null),
    limit: PUBLIC_FORM_RATE_LIMIT,
    windowSeconds: PUBLIC_FORM_RATE_WINDOW_SECONDS,
  });
  if (!allowed) {
    throw new AppError("RATE_LIMITED", "Too many submissions. Please wait a minute and try again.");
  }

  const payload = await getPublicFormBySlug(input.slug);
  if (!payload) {
    throw new AppError("NOT_FOUND", "This form is not available.");
  }

  const questions = payload.questions;

  // Files are only accepted for FILE_UPLOAD questions; everywhere else they are ignored.
  const uploadQuestions = questions.filter((q) => q.question_type === "FILE_UPLOAD");
  const answers: Record<string, unknown> = {};
  for (const question of questions) {
    if (question.question_type === "FILE_UPLOAD") continue;
    const raw = input.answers[question.question_key];
    answers[question.question_key] = Array.isArray(raw)
      ? raw.filter((value) => !isUploadedFileLike(value))
      : isUploadedFileLike(raw)
        ? ""
        : raw;
  }

  for (const question of questions) {
    if (!question.required) continue;
    if (question.question_type === "FILE_UPLOAD") {
      if (!pickUploadedFile(input.answers[question.question_key])) {
        throw new AppError("VALIDATION_ERROR", `Required file missing: ${question.label}`);
      }
      continue;
    }
    const raw = answers[question.question_key];
    const text =
      raw === null || raw === undefined
        ? ""
        : typeof raw === "string"
          ? raw.trim()
          : String(raw);
    if (!text && !(Array.isArray(raw) && raw.length > 0)) {
      throw new AppError("VALIDATION_ERROR", `Required question missing: ${question.label}`);
    }
  }

  // Validate every upload before anything is written (size, mime sniffing, extension).
  const preparedUploads: PreparedFormUpload[] = [];
  let totalBytes = 0;
  for (const question of uploadQuestions) {
    const file = pickUploadedFile(input.answers[question.question_key]);
    if (!file) continue;
    if (preparedUploads.length >= FORM_UPLOAD_MAX_FILES) {
      throw new AppError("VALIDATION_ERROR", "Too many files in one submission.");
    }
    const buffer = await file.arrayBuffer();
    totalBytes += buffer.byteLength;
    if (totalBytes > FORM_UPLOAD_MAX_TOTAL_BYTES) {
      throw new AppError("VALIDATION_ERROR", "Attached files are too large in total.");
    }
    let mime: string;
    try {
      mime = validateAdmissionUpload({
        fileName: file.name,
        declaredType: file.type,
        fileSize: file.size,
        buffer,
        allowedMimeTypes: FORM_UPLOAD_ALLOWED_MIME_TYPES,
        maxFileSizeMb: FORM_UPLOAD_MAX_FILE_MB,
        requireSniffedContent: true,
      });
    } catch (error) {
      if (error instanceof AppError && error.code === "VALIDATION_ERROR") {
        throw new AppError("VALIDATION_ERROR", `${question.label}: ${error.safeMessage}`);
      }
      throw error;
    }
    preparedUploads.push({
      question,
      fileName: sanitizeAdmissionFileName(file.name),
      mime,
      buffer,
    });
  }

  const service = createServiceRoleClient();
  const institutionId = payload.form.institution_id;
  const formId = payload.form.id;
  const versionId = payload.versionId;

  const { data: submission, error: submissionError } = await service
    .from("admission_form_submissions")
    .insert({
      institution_id: institutionId,
      form_id: formId,
      form_version_id: versionId,
      status: "SUBMITTED",
    })
    .select("id")
    .single();
  if (submissionError || !submission) {
    throw new AppError("INTERNAL_ERROR", "Unable to record form submission.");
  }

  const rejectSubmission = async () => {
    await service
      .from("admission_form_submissions")
      .update({ status: "REJECTED" })
      .eq("id", submission.id)
      .eq("institution_id", institutionId);
  };

  // Server-mediated, institution-scoped storage (same private bucket as application documents).
  const uploadedPaths: string[] = [];
  const uploadedByKey = new Map<string, FormUploadAnswer>();
  for (const upload of preparedUploads) {
    const storagePath = buildFormUploadStoragePath({
      institutionId,
      submissionId: submission.id as string,
      questionKey: upload.question.question_key,
      uniqueId: randomUUID(),
      safeFileName: upload.fileName,
    });
    const { error: uploadError } = await service.storage
      .from(ADMISSION_DOCUMENTS_BUCKET)
      .upload(storagePath, upload.buffer, { contentType: upload.mime, upsert: false });
    if (uploadError) {
      logger.error("Public form upload failed", { code: uploadError.message });
      await removeFormUploadObjects(service, uploadedPaths);
      await rejectSubmission();
      throw new AppError("INTERNAL_ERROR", "File upload failed. Please try again.");
    }
    uploadedPaths.push(storagePath);
    uploadedByKey.set(upload.question.question_key, {
      kind: "FILE_UPLOAD",
      storage_bucket: ADMISSION_DOCUMENTS_BUCKET,
      storage_path: storagePath,
      original_file_name: upload.fileName,
      mime_type: upload.mime,
      file_size_bytes: upload.buffer.byteLength,
      application_document_id: null,
      document_type_id: null,
    });
  }

  const answerRows = questions.map((question) => {
    if (question.question_type === "FILE_UPLOAD") {
      const stored = uploadedByKey.get(question.question_key) ?? null;
      return {
        institution_id: institutionId,
        submission_id: submission.id,
        question_id: question.id!,
        question_key: question.question_key,
        mapping_key: question.mapping_key ?? null,
        value_text: stored?.original_file_name ?? null,
        value_json: stored,
      };
    }
    const normalized = normalizeAnswerValue(answers[question.question_key]);
    return {
      institution_id: institutionId,
      submission_id: submission.id,
      question_id: question.id!,
      question_key: question.question_key,
      mapping_key: question.mapping_key ?? null,
      value_text: normalized.value_text,
      value_json: normalized.value_json,
    };
  });

  if (answerRows.some((row) => !row.question_id)) {
    await removeFormUploadObjects(service, uploadedPaths);
    throw new AppError("INTERNAL_ERROR", "Published form questions are invalid.");
  }

  const { error: answersError } = await service.from("admission_form_answers").insert(answerRows);
  if (answersError) {
    await removeFormUploadObjects(service, uploadedPaths);
    await rejectSubmission();
    throw new AppError("INTERNAL_ERROR", "Unable to store form answers.");
  }

  if (payload.form.form_type === "ENQUIRY") {
    return {
      submissionId: submission.id as string,
      formType: payload.form.form_type,
    };
  }

  const mapped = mapAnswersToIntakeFields(
    questions.map((q) => ({
      question_key: q.question_key,
      mapping_key: q.mapping_key ?? null,
    })),
    answers,
  );
  const offeringId = await resolveOfferingId(
    service,
    institutionId,
    mapped.offeringId,
    mapped.programmeCode,
  );

  const intake = await processAdmissionApplicationIntake({
    institutionId,
    channel: "PUBLIC_FORM",
    firstName: mapped.firstName,
    middleName: mapped.middleName,
    lastName: mapped.lastName,
    email: mapped.email,
    mobile: mapped.mobile,
    dateOfBirth: mapped.dateOfBirth,
    admissionProgramOfferingId: offeringId ?? "",
    formId,
    formSubmissionId: submission.id as string,
    payload: {
      answers: stripFilesFromAnswers(answers),
      uploads: [...uploadedByKey.keys()],
      slug: input.slug.trim(),
    },
    submit: true,
    externalSubmissionId: submission.id as string,
  });

  if (intake.applicationId) {
    await service
      .from("admission_form_submissions")
      .update({
        applicant_id: intake.applicantId,
        application_id: intake.applicationId,
        status: intake.outcome === "INVALID" ? "REJECTED" : "PROCESSED",
      })
      .eq("id", submission.id)
      .eq("institution_id", institutionId);
  }

  if (intake.outcome === "INVALID") {
    throw new AppError(
      "VALIDATION_ERROR",
      intake.reason ?? "Application could not be created from this submission.",
    );
  }

  if (intake.applicationId && uploadedByKey.size > 0) {
    await linkFormUploadsToApplicationDocuments({
      service,
      institutionId,
      applicationId: intake.applicationId,
      submissionId: submission.id as string,
      uploads: uploadQuestions
        .filter((question) => uploadedByKey.has(question.question_key))
        .map((question) => ({
          question,
          answer: uploadedByKey.get(question.question_key)!,
        })),
    });
  }

  return {
    submissionId: submission.id as string,
    formType: payload.form.form_type,
    intakeOutcome: intake.outcome,
    applicationId: intake.applicationId,
    applicationNumber: intake.applicationNumber,
    applicantId: intake.applicantId,
  };
}

export type AdmissionFormAttachment = {
  answerId: string;
  submissionId: string;
  questionKey: string;
  questionLabel: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  submittedAt: string | null;
  /** Set when the upload was also linked to an application document row. */
  applicationDocumentId: string | null;
};

const FORM_ATTACHMENT_URL_TTL_SECONDS = 120;

/** FILE_UPLOAD answers submitted through a public form that created this application. */
export async function listFormAttachmentsForApplication(
  applicationId: string,
): Promise<AdmissionFormAttachment[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: submissions, error: submissionError } = await supabase
    .from("admission_form_submissions")
    .select("id, submitted_at")
    .eq("institution_id", institutionId)
    .eq("application_id", applicationId);
  if (submissionError) throw new AppError("INTERNAL_ERROR");
  if (!submissions || submissions.length === 0) return [];

  const submittedAtById = new Map(
    submissions.map((row) => [row.id as string, (row.submitted_at as string | null) ?? null]),
  );
  const { data: answers, error: answersError } = await supabase
    .from("admission_form_answers")
    .select("id, submission_id, question_key, value_json, admission_form_questions(label)")
    .eq("institution_id", institutionId)
    .in("submission_id", [...submittedAtById.keys()])
    .eq("value_json->>kind", "FILE_UPLOAD");
  if (answersError) throw new AppError("INTERNAL_ERROR");

  const attachments: AdmissionFormAttachment[] = [];
  for (const row of answers ?? []) {
    if (!isFormUploadAnswer(row.value_json)) continue;
    const question = Array.isArray(row.admission_form_questions)
      ? row.admission_form_questions[0]
      : row.admission_form_questions;
    attachments.push({
      answerId: row.id as string,
      submissionId: row.submission_id as string,
      questionKey: row.question_key as string,
      questionLabel: (question?.label as string | undefined) ?? (row.question_key as string),
      fileName: row.value_json.original_file_name,
      mimeType: row.value_json.mime_type,
      fileSizeBytes: row.value_json.file_size_bytes,
      submittedAt: submittedAtById.get(row.submission_id as string) ?? null,
      applicationDocumentId: row.value_json.application_document_id ?? null,
    });
  }
  return attachments;
}

/**
 * Short-lived signed URL for a form attachment. The answer is read through the
 * staff session (RLS: own institution) and the object path must carry the
 * same institution prefix before the service role signs it.
 */
export async function getFormAttachmentSecureUrl(answerId: string) {
  requireConfigured();
  requireServiceRole();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: answer, error } = await supabase
    .from("admission_form_answers")
    .select("id, submission_id, value_json")
    .eq("id", answerId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!answer || !isFormUploadAnswer(answer.value_json)) {
    throw new AppError("NOT_FOUND", "Attachment was not found.");
  }
  const stored = answer.value_json;
  if (
    stored.storage_bucket !== ADMISSION_DOCUMENTS_BUCKET ||
    !stored.storage_path.startsWith(`${institutionId}/`)
  ) {
    throw new AppError("NOT_FOUND", "Attachment was not found.");
  }

  const service = createServiceRoleClient();
  const { assertRowVisibleToActor, loadActorScopeContext } = await import(
    "@/server/identity/service-scope"
  );
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  if (stored.application_document_id) {
    await assertRowVisibleToActor(
      scopeCtx,
      "admission_application_documents",
      stored.application_document_id,
      { service },
    );
  }
  if ((answer as { submission_id?: string | null }).submission_id) {
    const { data: submission } = await service
      .from("admission_form_submissions")
      .select("application_id, lead_id")
      .eq("id", String((answer as { submission_id?: string | null }).submission_id))
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (submission?.application_id) {
      await assertRowVisibleToActor(scopeCtx, "admission_applications", String(submission.application_id), {
        service,
      });
    }
    if (submission?.lead_id) {
      await assertRowVisibleToActor(scopeCtx, "admission_leads", String(submission.lead_id), {
        service,
      });
    }
  }
  const { data: signed, error: signError } = await service.storage
    .from(stored.storage_bucket)
    .createSignedUrl(stored.storage_path, FORM_ATTACHMENT_URL_TTL_SECONDS);
  if (signError || !signed?.signedUrl) {
    logger.error("Form attachment signed URL failed", { code: signError?.message });
    throw new AppError("INTERNAL_ERROR", "Unable to create a secure download link.");
  }
  return {
    url: signed.signedUrl,
    expiresInSeconds: FORM_ATTACHMENT_URL_TTL_SECONDS,
    fileName: stored.original_file_name,
    mimeType: stored.mime_type,
  };
}
