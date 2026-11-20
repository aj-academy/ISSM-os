"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  archiveForm,
  createForm,
  deleteUnusedForm,
  duplicateForm,
  ensurePublicLink,
  getFormAttachmentSecureUrl,
  getFormDetail,
  listForms,
  publishForm,
  restoreForm,
  saveFormQuestions,
  unpublishForm,
  updateFormDraft,
  type AdmissionFormQuestion,
  type AdmissionFormType,
} from "@/server/services/admissions/application-forms";

export type AdmissionsFormActionResult =
  | { ok: true; message: string; id?: string; slug?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const FORMS_PATH = "/admissions/applications/forms";

function revalidateForms(formId?: string) {
  revalidatePath(FORMS_PATH);
  revalidatePath("/admissions/applications");
  revalidatePath("/admissions/dashboard");
  if (formId) revalidatePath(`${FORMS_PATH}/${formId}`);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string; slug?: string } | unknown>,
): Promise<AdmissionsFormActionResult> {
  try {
    const result = await work();
    revalidateForms(
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined,
    );
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    const slug =
      result && typeof result === "object" && "slug" in result && typeof result.slug === "string"
        ? result.slug
        : undefined;
    return { ok: true, message: label, id, slug };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions form action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function listFormsAction(): Promise<
  AdmissionsFormActionResult & { forms?: Awaited<ReturnType<typeof listForms>> }
> {
  try {
    const forms = await listForms();
    return { ok: true, message: "Forms loaded.", forms };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function getFormDetailAction(formId: string) {
  try {
    const detail = await getFormDetail(formId);
    return { ok: true as const, message: "Form loaded.", detail };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createFormAction(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  return run("Form created.", () =>
    createForm(
      {
        code: String(payload.code ?? ""),
        title: String(payload.title ?? ""),
        description: String(payload.description ?? "") || null,
        formType: (payload.formType as AdmissionFormType | undefined) ?? undefined,
      },
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

export async function updateFormDraftAction(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  const id = String(formData.get("id") ?? payload.id ?? "");
  return run("Form updated.", () =>
    updateFormDraft(
      {
        id,
        code: payload.code !== undefined ? String(payload.code) : undefined,
        title: payload.title !== undefined ? String(payload.title) : undefined,
        description:
          payload.description !== undefined ? String(payload.description) || null : undefined,
        formType: payload.formType as AdmissionFormType | undefined,
      },
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

export async function saveFormQuestionsAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? "");
  const questionsJson = String(formData.get("questionsJson") ?? "[]");
  let questions: AdmissionFormQuestion[] = [];
  try {
    questions = JSON.parse(questionsJson) as AdmissionFormQuestion[];
  } catch {
    return { ok: false, message: "Invalid questions payload." };
  }
  return run("Questions saved.", async () => {
    await saveFormQuestions(formId, questions, String(formData.get("institutionId") ?? ""));
    return { id: formId };
  });
}

export async function publishFormAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? formData.get("id") ?? "");
  return run("Form published.", () =>
    publishForm(formId, String(formData.get("institutionId") ?? "")),
  );
}

export async function unpublishFormAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? formData.get("id") ?? "");
  return run("Form unpublished.", () =>
    unpublishForm(formId, String(formData.get("institutionId") ?? "")),
  );
}

export async function archiveFormAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? formData.get("id") ?? "");
  return run("Form archived.", () =>
    archiveForm(formId, String(formData.get("institutionId") ?? "")),
  );
}

export async function restoreFormAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? formData.get("id") ?? "");
  return run("Form restored.", () =>
    restoreForm(formId, String(formData.get("institutionId") ?? "")),
  );
}

export async function deleteUnusedFormAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? formData.get("id") ?? "");
  return run("Form deleted.", () =>
    deleteUnusedForm(formId, String(formData.get("institutionId") ?? "")),
  );
}

export async function duplicateFormAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? formData.get("id") ?? "");
  const payload = admissionsFormPayload(formData);
  return run("Form duplicated.", () =>
    duplicateForm(
      formId,
      { code: String(payload.code ?? ""), title: String(payload.title ?? "") || undefined },
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

export async function ensurePublicLinkAction(formData: FormData) {
  const formId = String(formData.get("formId") ?? formData.get("id") ?? "");
  return run("Public link ready.", async () => {
    const link = await ensurePublicLink(formId);
    return { id: formId, slug: link.slug };
  });
}

export async function getFormAttachmentUrlAction(formData: FormData) {
  try {
    const result = await getFormAttachmentSecureUrl(String(formData.get("answerId") ?? ""));
    return {
      ok: true as const,
      message: "Secure link ready.",
      url: result.url,
      fileName: result.fileName,
      mimeType: result.mimeType,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions form attachment URL failed");
    }
    return { ok: false as const, message: safe.message };
  }
}
