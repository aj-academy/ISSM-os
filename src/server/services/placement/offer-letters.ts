import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assertPlacementOfferLetterStorageTarget,
  buildPlacementOfferLetterVersionStoragePath,
  normalizePlacementOfferLetterMime,
  sanitizePlacementOfferLetterFileName,
  validatePlacementOfferLetterUpload,
  PLACEMENT_OFFER_LETTER_BUCKET,
} from "@/lib/placement/offer-letter";
import { dataClassColumnMissing } from "@/lib/identity/data-class";
import { assertCanManagePlacementOffer, assertCanPublishPlacementOffer } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolvePlacementSelectedCampusContext } from "@/server/services/placement/campus-scope";
import type { PlacementOfferLetterDocument } from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function assertUuid(value: string, message: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new AppError("NOT_FOUND", message);
  }
}

/** Require at least a placement operator; admin-only operations check publish permission. */
async function requireOperator() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementOffer(session.roles);
  return session;
}

async function requireAdmin() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanPublishPlacementOffer(session.roles, session.moduleRoles);
  return session;
}

const OFFER_LETTER_NOT_SAVED =
  "Offer letter was not saved. The previous letter is unchanged.";

type LetterService = ReturnType<typeof createServiceRoleClient>;

async function removeUploadedOfferLetter(service: LetterService, storagePath: string) {
  const { error } = await service.storage.from(PLACEMENT_OFFER_LETTER_BUCKET).remove([storagePath]);
  if (error) {
    logger.error("Offer letter cleanup failed", { message: error.message });
  }
}

async function restoreCurrentOfferLetters(
  service: LetterService,
  institutionId: string,
  documentIds: string[],
) {
  if (documentIds.length === 0) return;
  const { error } = await service
    .from("placement_offer_letter_documents")
    .update({ is_current: true, replaced_at: null } as Record<string, unknown>)
    .eq("institution_id", institutionId)
    .in("id", documentIds);
  if (error) {
    logger.error("Offer letter history restore failed", { code: error.code });
  }
}

function mapLetterDocRow(row: Record<string, unknown>): PlacementOfferLetterDocument {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    offer_id: String(row.offer_id),
    storage_bucket: String(row.storage_bucket),
    storage_path: String(row.storage_path),
    file_name: String(row.file_name),
    mime_type: String(row.mime_type),
    size_bytes: Number(row.size_bytes),
    uploaded_by: row.uploaded_by != null ? String(row.uploaded_by) : null,
    uploaded_at: String(row.uploaded_at),
    replaced_at: row.replaced_at != null ? String(row.replaced_at) : null,
    is_current: Boolean(row.is_current),
    created_at: String(row.created_at),
  };
}

/**
 * Attach (upload) an offer letter file for a placement offer.
 * Admin only (canPublishPlacementOffer).
 * Stores a new private object and records document history before reporting success.
 * A repeated file name does not overwrite an earlier version.
 */
export async function attachPlacementOfferLetter(input: {
  offerId: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  bytes: Uint8Array;
}): Promise<{ storagePath: string; signedUrl?: string }> {
  const session = await requireAdmin();
  assertUuid(input.offerId, "Offer was not found.");

  const mimeType = normalizePlacementOfferLetterMime(input.fileName, input.mimeType);
  const validation = validatePlacementOfferLetterUpload({
    fileName: input.fileName,
    mimeType,
    byteSize: input.byteSize,
  });
  if (!validation.ok) {
    throw new AppError("VALIDATION_ERROR", validation.message);
  }

  // Load the offer under RLS first to verify institution, campus, and scope visibility.
  const supabase = await createAuthenticatedServerClient();
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  type ScopedOfferRow = {
    id?: string;
    institution_id?: string;
    campus_id?: string | null;
    status?: string;
    scope_id?: string | null;
  };
  let offer: ScopedOfferRow | null = null;
  let offerError: { code?: string; message?: string } | null = null;
  const scopedOffer = await supabase
    .from("placement_offers")
    .select("id, institution_id, campus_id, status, scope_id")
    .eq("id", input.offerId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  const missingScopeColumn = Boolean(
    scopedOffer.error &&
      (scopedOffer.error.code === "42703" ||
        scopedOffer.error.code === "PGRST204" ||
        dataClassColumnMissing({ code: scopedOffer.error.code, message: `${scopedOffer.error.message ?? ""} scope_id` }))
  );
  if (missingScopeColumn) {
    const legacyOffer = await supabase
      .from("placement_offers")
      .select("id, institution_id, campus_id, status")
      .eq("id", input.offerId)
      .eq("institution_id", session.user.institution_id)
      .maybeSingle();
    offer = (legacyOffer.data as ScopedOfferRow | null) ?? null;
    offerError = legacyOffer.error;
  } else {
    offer = (scopedOffer.data as ScopedOfferRow | null) ?? null;
    offerError = scopedOffer.error;
  }
  if (offerError) {
    logger.error("Offer letter attach: offer load failed", { code: offerError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!offer) throw new AppError("NOT_FOUND", "Offer was not found.");
  if (campusId && offer.campus_id && String(offer.campus_id) !== campusId) {
    throw new AppError("FORBIDDEN", "This offer belongs to another campus. Switch campus to continue.");
  }
  const offerScopeId = typeof offer.scope_id === "string" ? offer.scope_id : null;

  const institutionId = String(session.user.institution_id);
  const sanitizedName = sanitizePlacementOfferLetterFileName(input.fileName);
  const storagePath = buildPlacementOfferLetterVersionStoragePath({
    institutionId,
    offerId: input.offerId,
    fileName: sanitizedName,
    versionId: crypto.randomUUID(),
  });

  assertPlacementOfferLetterStorageTarget({
    bucket: PLACEMENT_OFFER_LETTER_BUCKET,
    path: storagePath,
    institutionId,
    offerId: input.offerId,
  });

  const serviceSupabase = createServiceRoleClient();
  const { error: uploadError } = await serviceSupabase.storage
    .from(PLACEMENT_OFFER_LETTER_BUCKET)
    .upload(storagePath, input.bytes, {
      contentType: mimeType,
      upsert: false,
    });
  if (uploadError) {
    logger.error("Offer letter upload failed", { message: uploadError.message });
    throw new AppError("INTERNAL_ERROR", "Failed to upload offer letter.");
  }

  const now = new Date().toISOString();
  const { data: previousCurrent, error: previousError } = await serviceSupabase
    .from("placement_offer_letter_documents")
    .select("id")
    .eq("offer_id", input.offerId)
    .eq("institution_id", institutionId)
    .eq("is_current", true);
  if (previousError) {
    logger.error("Offer letter history lookup failed", { code: previousError.code });
    await removeUploadedOfferLetter(serviceSupabase, storagePath);
    throw new AppError("INTERNAL_ERROR", OFFER_LETTER_NOT_SAVED);
  }

  const previousIds = ((previousCurrent ?? []) as { id: string }[]).map((row) => String(row.id));
  if (previousIds.length > 0) {
    const { error: demoteError } = await serviceSupabase
      .from("placement_offer_letter_documents")
      .update({ replaced_at: now, is_current: false } as Record<string, unknown>)
      .eq("offer_id", input.offerId)
      .eq("institution_id", institutionId)
      .eq("is_current", true);
    if (demoteError) {
      logger.error("Offer letter history replace failed", { code: demoteError.code });
      await removeUploadedOfferLetter(serviceSupabase, storagePath);
      throw new AppError("INTERNAL_ERROR", OFFER_LETTER_NOT_SAVED);
    }
  }

  const { data: inserted, error: insertError } = await serviceSupabase
    .from("placement_offer_letter_documents")
    .insert({
      institution_id: institutionId,
      offer_id: input.offerId,
      storage_bucket: PLACEMENT_OFFER_LETTER_BUCKET,
      storage_path: storagePath,
      file_name: sanitizedName,
      mime_type: mimeType,
      size_bytes: input.byteSize,
      uploaded_by: session.user.id,
      uploaded_at: now,
      is_current: true,
      ...(offerScopeId ? { scope_id: offerScopeId } : {}),
    } as Record<string, unknown>)
    .select("id")
    .single();
  if (insertError || !inserted) {
    logger.error("Offer letter history insert failed", { code: insertError?.code });
    await restoreCurrentOfferLetters(serviceSupabase, institutionId, previousIds);
    await removeUploadedOfferLetter(serviceSupabase, storagePath);
    throw new AppError("INTERNAL_ERROR", OFFER_LETTER_NOT_SAVED);
  }

  // placement_offers grants SELECT only to authenticated; staff writes go through
  // privileged server helpers. Use the same service-role client as history writes.
  const { data: updatedOffer, error: offerUpdateError } = await serviceSupabase
    .from("placement_offers")
    .update({
      offer_letter_storage_bucket: PLACEMENT_OFFER_LETTER_BUCKET,
      offer_letter_storage_path: storagePath,
      offer_letter_file_name: sanitizedName,
      offer_letter_mime_type: mimeType,
      offer_letter_size_bytes: input.byteSize,
      offer_letter_uploaded_at: now,
      offer_letter_uploaded_by: session.user.id,
      updated_at: now,
      updated_by: session.user.id,
    } as Record<string, unknown>)
    .eq("id", input.offerId)
    .eq("institution_id", institutionId)
    .select("id");
  if (offerUpdateError || !updatedOffer?.length) {
    logger.error("Offer letter metadata update failed", { code: offerUpdateError?.code });
    await serviceSupabase
      .from("placement_offer_letter_documents")
      .delete()
      .eq("id", String((inserted as { id: string }).id))
      .eq("institution_id", institutionId);
    await restoreCurrentOfferLetters(serviceSupabase, institutionId, previousIds);
    await removeUploadedOfferLetter(serviceSupabase, storagePath);
    throw new AppError("INTERNAL_ERROR", OFFER_LETTER_NOT_SAVED);
  }

  return { storagePath };
}

/**
 * Mark that the offer letter has been received by the student.
 * Admin only. Uses the mark_placement_offer_letter_received RPC if available;
 * falls back to a direct update.
 */
export async function markPlacementOfferLetterReceived(
  offerId: string,
): Promise<{ receivedAt: string }> {
  const session = await requireAdmin();
  assertUuid(offerId, "Offer was not found.");

  const supabase = await createAuthenticatedServerClient();

  // Try RPC first (post-migration)
  const { error: rpcError } = await supabase.rpc("mark_placement_offer_letter_received", {
    p_offer_id: offerId,
  });

  if (rpcError) {
    if (rpcError.code === "PGRST202") {
      // RPC not available (pre-migration) — fallback to direct update
      logger.info("mark_placement_offer_letter_received RPC not found; using direct update");
      const now = new Date().toISOString();
      const { error: updateError } = await supabase
        .from("placement_offers")
        .update({
          offer_letter_received_at: now,
          offer_letter_received_by: session.user.id,
        } as Record<string, unknown>)
        .eq("id", offerId)
        .eq("institution_id", session.user.institution_id);
      if (updateError) {
        logger.error("Offer letter: could not mark received", { code: updateError.code });
        throw new AppError(
          "INTERNAL_ERROR",
          "Offer letter receipt could not be recorded. Try again or contact your administrator.",
        );
      }
      return { receivedAt: now };
    }
    const message = rpcError.message ?? "";
    if (message.includes("PLACEMENT_OFFER_UNAUTHENTICATED")) throw new AppError("UNAUTHENTICATED");
    if (message.includes("PLACEMENT_OFFER_FORBIDDEN_RECEIPT")) {
      throw new AppError("FORBIDDEN", "Only Placement Admin can mark offer letter as received.");
    }
    if (message.includes("PLACEMENT_OFFER_NOT_FOUND")) throw new AppError("NOT_FOUND", "Offer was not found.");
    logger.error("mark_placement_offer_letter_received failed", { code: rpcError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return { receivedAt: new Date().toISOString() };
}

/**
 * Get a short-lived signed URL for the current offer letter file.
 * Readable by any placement operator.
 */
export async function getPlacementOfferLetterSignedUrl(
  offerId: string,
): Promise<{ url: string; fileName: string } | null> {
  const session = await requireOperator();
  assertUuid(offerId, "Offer was not found.");

  const supabase = await createAuthenticatedServerClient();
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  const { data: offer, error } = await supabase
    .from("placement_offers")
    .select(
      "id, institution_id, campus_id, offer_letter_storage_bucket, offer_letter_storage_path, offer_letter_file_name",
    )
    .eq("id", offerId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error || !offer) return null;
  if (campusId && offer.campus_id && String(offer.campus_id) !== campusId) {
    return null;
  }

  const path = (offer as Record<string, unknown>).offer_letter_storage_path as string | null;
  const bucket =
    ((offer as Record<string, unknown>).offer_letter_storage_bucket as string | null) ||
    PLACEMENT_OFFER_LETTER_BUCKET;
  if (!path || bucket !== PLACEMENT_OFFER_LETTER_BUCKET) return null;

  try {
    assertPlacementOfferLetterStorageTarget({
      bucket,
      path,
      institutionId: session.user.institution_id,
      offerId,
    });
  } catch {
    throw new AppError("FORBIDDEN", "Offer letter storage path is not authorized.");
  }

  // Authorized operator + institution-scoped path check above; sign via service role
  // so access works even when storage RLS policies are mid-migration.
  const service = createServiceRoleClient();
  const { data: signed, error: signError } = await service.storage
    .from(PLACEMENT_OFFER_LETTER_BUCKET)
    .createSignedUrl(path, 120);
  if (signError || !signed?.signedUrl) {
    logger.warn("Could not create signed URL for offer letter", { offerId });
    return null;
  }

  return {
    url: signed.signedUrl,
    fileName: String((offer as Record<string, unknown>).offer_letter_file_name ?? "offer-letter"),
  };
}

/**
 * List the current offer letter document metadata for an offer.
 * Returns an empty array if the table doesn't exist yet (pre-migration).
 */
export async function listPlacementOfferLetterDocuments(
  offerId: string,
): Promise<PlacementOfferLetterDocument[]> {
  const session = await requireOperator();
  assertUuid(offerId, "Offer was not found.");

  const supabase = await createAuthenticatedServerClient();
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  if (campusId) {
    const { data: offer } = await supabase
      .from("placement_offers")
      .select("campus_id")
      .eq("id", offerId)
      .eq("institution_id", session.user.institution_id)
      .maybeSingle();
    if (offer?.campus_id && String(offer.campus_id) !== campusId) {
      return [];
    }
  }
  const { data, error } = await supabase
    .from("placement_offer_letter_documents")
    .select("*")
    .eq("offer_id", offerId)
    .order("uploaded_at", { ascending: false });

  if (error) {
    // Table may not exist pre-migration
    logger.warn("Offer letter docs: table query failed (pre-migration?)", { code: error.code });
    return [];
  }

  return ((data ?? []) as Record<string, unknown>[]).map(mapLetterDocRow);
}
