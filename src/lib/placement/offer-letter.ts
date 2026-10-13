/**
 * Placement Offer Letter — path builders and upload validation.
 *
 * Offer letters are stored in the placement-documents bucket under:
 *   {institution_id}/offers/{offer_id}/letters/{sanitized_filename}
 */

import { PLACEMENT_DOCUMENTS_BUCKET } from "@/types/placement";

export const PLACEMENT_OFFER_LETTER_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

/** Matches the private placement-documents bucket, which allows PDF only. */
export const PLACEMENT_OFFER_LETTER_MIME = "application/pdf";

export const PLACEMENT_OFFER_LETTER_BUCKET = PLACEMENT_DOCUMENTS_BUCKET;

/** Sanitize the uploaded file name to a safe storage-compatible form. */
export function sanitizePlacementOfferLetterFileName(name: string): string {
  const base = name.replace(/[^\w.\-()+ ]+/g, "_").trim();
  const clipped = (base || "offer-letter").slice(0, 180);
  return clipped.toLowerCase().endsWith(".pdf") ? clipped : `${clipped}.pdf`;
}

/**
 * Build the storage path for an offer letter file.
 * Schema: {institutionId}/offers/{offerId}/letters/{filename}
 */
export function buildPlacementOfferLetterStoragePath(input: {
  institutionId: string;
  offerId: string;
  fileName: string;
}): string {
  return [
    input.institutionId,
    "offers",
    input.offerId,
    "letters",
    sanitizePlacementOfferLetterFileName(input.fileName),
  ].join("/");
}

/**
 * Each upload gets its own object name so a later file with the same
 * original name cannot overwrite an earlier version.
 * Shape: {institutionId}/offers/{offerId}/letters/{versionId}-{filename}
 */
export function buildPlacementOfferLetterVersionStoragePath(input: {
  institutionId: string;
  offerId: string;
  fileName: string;
  versionId: string;
}): string {
  const versionId = input.versionId.trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(versionId)) {
    throw new Error("PLACEMENT_OFFER_LETTER_VERSION_REJECTED");
  }
  return [
    input.institutionId,
    "offers",
    input.offerId,
    "letters",
    `${versionId}-${sanitizePlacementOfferLetterFileName(input.fileName)}`,
  ].join("/");
}

/**
 * Browsers sometimes omit a PDF MIME type. The storage bucket accepts application/pdf only.
 */
export function normalizePlacementOfferLetterMime(fileName: string, mimeType: string): string {
  const mime = mimeType.trim().toLowerCase();
  if (
    fileName.trim().toLowerCase().endsWith(".pdf") &&
    (mime === "" || mime === "application/octet-stream")
  ) {
    return PLACEMENT_OFFER_LETTER_MIME;
  }
  return mime;
}

/**
 * Validate an offer letter upload.
 * Accepts a PDF up to 10 MB, matching the placement-documents bucket.
 */
export function validatePlacementOfferLetterUpload(input: {
  fileName: string;
  mimeType: string;
  byteSize: number;
}): { ok: true } | { ok: false; message: string } {
  const fileName = input.fileName.trim();
  if (!fileName) {
    return { ok: false, message: "Choose a file to upload." };
  }
  if (!fileName.toLowerCase().endsWith(".pdf")) {
    return { ok: false, message: "Upload a PDF file only." };
  }
  const mimeType = normalizePlacementOfferLetterMime(fileName, input.mimeType);
  if (mimeType !== PLACEMENT_OFFER_LETTER_MIME) {
    return { ok: false, message: "Upload a PDF file only." };
  }
  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    return { ok: false, message: "The selected file is empty." };
  }
  if (input.byteSize > PLACEMENT_OFFER_LETTER_MAX_BYTES) {
    return { ok: false, message: "File must be 10 MB or smaller." };
  }
  return { ok: true };
}

/**
 * Assert that a storage target (bucket + path) is a valid offer-letter location
 * scoped to a specific institution + offer.
 * Throws a string error code if rejected.
 */
export function assertPlacementOfferLetterStorageTarget(input: {
  bucket: string;
  path: string;
  institutionId: string;
  offerId: string;
}): void {
  if (input.bucket !== PLACEMENT_OFFER_LETTER_BUCKET) {
    throw new Error("PLACEMENT_OFFER_LETTER_BUCKET_REJECTED");
  }
  const expectedPrefix = `${input.institutionId}/offers/${input.offerId}/letters/`;
  if (!input.path.startsWith(expectedPrefix) || input.path.includes("..")) {
    throw new Error("PLACEMENT_OFFER_LETTER_PATH_REJECTED");
  }
}
