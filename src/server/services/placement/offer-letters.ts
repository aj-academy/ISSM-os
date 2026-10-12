import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assertPlacementOfferLetterStorageTarget,
  buildPlacementOfferLetterStoragePath,
  normalizePlacementOfferLetterMime,
  sanitizePlacementOfferLetterFileName,
  validatePlacementOfferLetterUpload,
  PLACEMENT_OFFER_LETTER_BUCKET,
} from "@/lib/placement/offer-letter";
import { assertCanManagePlacementOffer, assertCanPublishPlacementOffer } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { PlacementOfferLetterDocument } from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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
 * Stores the file and records the upload metadata on placement_offers
 * and placement_offer_letter_documents (if the table exists).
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

  // Load the offer to verify institution scope
  const supabase = await createAuthenticatedServerClient();
  const { data: offer, error: offerError } = await supabase
    .from("placement_offers")
    .select("id, institution_id, status")
    .eq("id", input.offerId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (offerError) {
    logger.error("Offer letter attach: offer load failed", { code: offerError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!offer) throw new AppError("NOT_FOUND", "Offer was not found.");

  const institutionId = String(session.user.institution_id);
  const sanitizedName = sanitizePlacementOfferLetterFileName(input.fileName);
  const storagePath = buildPlacementOfferLetterStoragePath({
    institutionId,
    offerId: input.offerId,
    fileName: sanitizedName,
  });

  assertPlacementOfferLetterStorageTarget({
    bucket: PLACEMENT_OFFER_LETTER_BUCKET,
    path: storagePath,
    institutionId,
    offerId: input.offerId,
  });

  // Upload using service role to bypass RLS on storage
  const serviceSupabase = createServiceRoleClient();
  const { error: uploadError } = await serviceSupabase.storage
    .from(PLACEMENT_OFFER_LETTER_BUCKET)
    .upload(storagePath, input.bytes, {
      contentType: mimeType,
      upsert: true,
    });
  if (uploadError) {
    logger.error("Offer letter upload failed", { message: uploadError.message });
    throw new AppError("INTERNAL_ERROR", "Failed to upload offer letter.");
  }

  const now = new Date().toISOString();

  // Update current letter metadata on placement_offers (best-effort — columns may not exist pre-migration)
  try {
    await supabase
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
      .eq("id", input.offerId);
  } catch {
    logger.warn("Offer letter: could not update offer columns (pre-migration); continuing");
  }

  // Record in history table (best-effort — table may not exist pre-migration)
  try {
    // Mark existing current docs as replaced
    await serviceSupabase
      .from("placement_offer_letter_documents")
      .update({ replaced_at: now, is_current: false } as Record<string, unknown>)
      .eq("offer_id", input.offerId)
      .eq("is_current", true);
    // Insert new history row
    await serviceSupabase.from("placement_offer_letter_documents").insert({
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
    } as Record<string, unknown>);
  } catch {
    logger.warn("Offer letter: could not write to letter documents table (pre-migration)");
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
          "Offer letter receipt could not be recorded. Confirm the letter migration is applied.",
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
  const { data: offer, error } = await supabase
    .from("placement_offers")
    .select(
      "id, institution_id, offer_letter_storage_bucket, offer_letter_storage_path, offer_letter_file_name",
    )
    .eq("id", offerId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error || !offer) return null;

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
  await requireOperator();
  assertUuid(offerId, "Offer was not found.");

  const supabase = await createAuthenticatedServerClient();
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
