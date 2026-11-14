import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  FORM_DRAFT_DOMAINS,
  type FormDraftDomain,
  type FormDraftRecord,
  type FormDraftUpsertInput,
} from "@/lib/drafts/types";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isFormDraftsEnabled } from "@/server/services/form-drafts/gate";

function assertDomain(domain: string): asserts domain is FormDraftDomain {
  if (!(FORM_DRAFT_DOMAINS as readonly string[]).includes(domain)) {
    throw new AppError("VALIDATION_ERROR", "Unsupported draft domain.");
  }
}

function sanitizeRecordKey(recordKey: string) {
  const key = recordKey.trim();
  if (!key || key.length > 200) {
    throw new AppError("VALIDATION_ERROR", "Invalid draft record key.");
  }
  return key;
}

/**
 * Load a server-persisted draft for the current user + institution.
 * Returns null when feature is disabled or no draft exists.
 */
export async function loadFormDraft(input: {
  domain: string;
  recordKey: string;
}): Promise<FormDraftRecord | null> {
  if (!isFormDraftsEnabled()) return null;
  assertDomain(input.domain);
  const recordKey = sanitizeRecordKey(input.recordKey);
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("platform_form_drafts")
    .select("id, domain, record_key, version, payload, updated_at")
    .eq("institution_id", session.user.institution_id)
    .eq("user_id", session.user.id)
    .eq("domain", input.domain)
    .eq("record_key", recordKey)
    .maybeSingle();

  if (error) {
    // Table missing or RLS — fail closed without leaking schema details.
    logger.warn("Form draft load unavailable", { code: error.code ?? "UNKNOWN" });
    return null;
  }
  if (!data) return null;

  return {
    id: data.id as string,
    domain: data.domain as FormDraftDomain,
    recordKey: data.record_key as string,
    version: Number(data.version),
    updatedAt: data.updated_at as string,
    payload: (data.payload ?? {}) as Record<string, unknown>,
  };
}

/**
 * Upsert draft with optimistic concurrency on `version`.
 * Does not finalize business entities — drafts only.
 */
export async function upsertFormDraft(
  input: FormDraftUpsertInput,
): Promise<FormDraftRecord> {
  if (!isFormDraftsEnabled()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Draft recovery is not enabled in this environment.",
    );
  }
  assertDomain(input.domain);
  const recordKey = sanitizeRecordKey(input.recordKey);
  if (!input.payload || typeof input.payload !== "object" || Array.isArray(input.payload)) {
    throw new AppError("VALIDATION_ERROR", "Draft payload must be an object.");
  }

  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();

  const existing = await loadFormDraft({ domain: input.domain, recordKey });
  if (existing && input.expectedVersion != null && existing.version !== input.expectedVersion) {
    throw new AppError(
      "CONFLICT",
      "This draft was updated elsewhere. Reload before saving again.",
    );
  }

  const nextVersion = existing ? existing.version + 1 : 1;
  const row = {
    institution_id: session.user.institution_id,
    user_id: session.user.id,
    domain: input.domain,
    record_key: recordKey,
    version: nextVersion,
    payload: input.payload,
    idempotency_key: input.idempotencyKey?.slice(0, 120) ?? null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("platform_form_drafts")
    .upsert(row, { onConflict: "institution_id,user_id,domain,record_key" })
    .select("id, domain, record_key, version, payload, updated_at")
    .single();

  if (error || !data) {
    logger.error("Form draft upsert failed", { code: error?.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Could not save draft. Try again.");
  }

  return {
    id: data.id as string,
    domain: data.domain as FormDraftDomain,
    recordKey: data.record_key as string,
    version: Number(data.version),
    updatedAt: data.updated_at as string,
    payload: (data.payload ?? {}) as Record<string, unknown>,
  };
}

export async function clearFormDraft(input: { domain: string; recordKey: string }) {
  if (!isFormDraftsEnabled()) return;
  assertDomain(input.domain);
  const recordKey = sanitizeRecordKey(input.recordKey);
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();

  const { error } = await supabase
    .from("platform_form_drafts")
    .delete()
    .eq("institution_id", session.user.institution_id)
    .eq("user_id", session.user.id)
    .eq("domain", input.domain)
    .eq("record_key", recordKey);

  if (error) {
    logger.warn("Form draft clear failed", { code: error.code ?? "UNKNOWN" });
  }
}
