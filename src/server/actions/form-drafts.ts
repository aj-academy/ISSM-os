"use server";

import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import type { FormDraftDomain, FormDraftRecord } from "@/lib/drafts/types";
import {
  clearFormDraft,
  loadFormDraft,
  upsertFormDraft,
} from "@/server/services/form-drafts/store";
import { isFormDraftsEnabled } from "@/server/services/form-drafts/gate";

export type FormDraftActionResult =
  | { ok: true; draft: FormDraftRecord | null; enabled: boolean }
  | { ok: false; message: string; code?: string; enabled: boolean };

export async function getFormDraftAction(input: {
  domain: FormDraftDomain;
  recordKey: string;
}): Promise<FormDraftActionResult> {
  const enabled = isFormDraftsEnabled();
  if (!enabled) return { ok: true, draft: null, enabled: false };
  try {
    const draft = await loadFormDraft(input);
    return { ok: true, draft, enabled: true };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code, enabled: true };
  }
}

export async function saveFormDraftAction(input: {
  domain: FormDraftDomain;
  recordKey: string;
  expectedVersion: number | null;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}): Promise<FormDraftActionResult> {
  const enabled = isFormDraftsEnabled();
  if (!enabled) {
    return {
      ok: false,
      message: "Draft recovery is not enabled in this environment.",
      enabled: false,
    };
  }
  try {
    const draft = await upsertFormDraft(input);
    return { ok: true, draft, enabled: true };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code, enabled: true };
  }
}

export async function discardFormDraftAction(input: {
  domain: FormDraftDomain;
  recordKey: string;
}): Promise<FormDraftActionResult> {
  const enabled = isFormDraftsEnabled();
  if (!enabled) return { ok: true, draft: null, enabled: false };
  try {
    await clearFormDraft(input);
    return { ok: true, draft: null, enabled: true };
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, message: error.safeMessage, code: error.code, enabled: true };
    }
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, code: safe.code, enabled: true };
  }
}
