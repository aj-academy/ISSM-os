/**
 * Placement Offer Letter — path builders and upload validation.
 *
 * Offer letters are stored in the placement-documents bucket under:
 *   {institution_id}/offers/{offer_id}/letters/{sanitized_filename}
 */

import { PLACEMENT_DOCUMENTS_BUCKET } from "@/types/placement";

export const PLACEMENT_OFFER_LETTER_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

/** Accepted MIME types for offer letters. */
export const PLACEMENT_OFFER_LETTER_ACCEPTED_MIMES = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
] as const;
export type PlacementOfferLetterMime = (typeof PLACEMENT_OFFER_LETTER_ACCEPTED_MIMES)[number];

export const PLACEMENT_OFFER_LETTER_BUCKET = PLACEMENT_DOCUMENTS_BUCKET;

/** Sanitize the uploaded file name to a safe storage-compatible form. */
export function sanitizePlacementOfferLetterFileName(name: string): string {
  const base = name.replace(/[^\w.\-()+ ]+/g, "_").trim();
  const clipped = (base || "offer-letter").slice(0, 180);
  // Preserve extension if recognized; otherwise append .pdf
  const lower = clipped.toLowerCase();
  if (
    lower.endsWith(".pdf") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".png")
  ) {
    return clipped;
  }
  return `${clipped}.pdf`;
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
 * Validate an offer letter upload.
 * Accepts PDF, JPG/JPEG, PNG up to 10 MB.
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
  const lower = fileName.toLowerCase();
  const hasValidExt =
    lower.endsWith(".pdf") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".png");
  if (!hasValidExt) {
    return { ok: false, message: "Upload a PDF, JPG, or PNG offer letter." };
  }
  const isValidMime = (PLACEMENT_OFFER_LETTER_ACCEPTED_MIMES as readonly string[]).includes(
    input.mimeType,
  );
  if (!isValidMime) {
    return { ok: false, message: "Unsupported file type. Upload a PDF, JPG, or PNG." };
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
