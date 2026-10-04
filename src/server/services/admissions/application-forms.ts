import "server-only";

import { randomBytes } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { mapAnswersToIntakeFields } from "@/lib/admissions/application-form-mapping";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { processAdmissionApplicationIntake } from "@/server/services/admissions/application-intake";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function requireServiceRole() {
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function mapWriteError(error: { message?: string; code?: string } | null, conflict: string) {
  const message = error?.message ?? "";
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
  | "DECLARATION";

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
    .neq("status", "ARCHIVED")
    .order("updated_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionFormListItem[];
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

  const created = await createForm(
    {
      code: input.code,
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

export async function submitPublicForm(input: {
  slug: string;
  answers: Record<string, unknown>;
}): Promise<AdmissionFormSubmissionResult> {
  requireConfigured();
  requireServiceRole();

  const payload = await getPublicFormBySlug(input.slug);
  if (!payload) {
    throw new AppError("NOT_FOUND", "This form is not available.");
  }

  const questions = payload.questions;
  for (const question of questions) {
    if (!question.required) continue;
    const raw = input.answers[question.question_key];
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

  const answerRows = questions.map((question) => {
    const raw = input.answers[question.question_key];
    const normalized = normalizeAnswerValue(raw);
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
    throw new AppError("INTERNAL_ERROR", "Published form questions are invalid.");
  }

  const { error: answersError } = await service.from("admission_form_answers").insert(answerRows);
  if (answersError) {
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
    input.answers,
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
    payload: { answers: input.answers, slug: input.slug.trim() },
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

  return {
    submissionId: submission.id as string,
    formType: payload.form.form_type,
    intakeOutcome: intake.outcome,
    applicationId: intake.applicationId,
    applicationNumber: intake.applicationNumber,
    applicantId: intake.applicantId,
  };
}
