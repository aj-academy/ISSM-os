/**
 * Client-safe types and pure helpers for the public student document portal.
 *
 * SECURITY: nothing exported here may carry staff notes, verification remarks,
 * lead source, storage paths, token hashes or other applicants' data.
 */

export type DocumentPortalItemStatus =
  | "MISSING"
  | "UPLOADED"
  | "UNDER_REVIEW"
  | "VERIFIED"
  | "REJECTED";

export const DOCUMENT_PORTAL_STATUS_LABELS: Record<DocumentPortalItemStatus, string> = {
  MISSING: "Not uploaded",
  UPLOADED: "Received",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  REJECTED: "Needs re-upload",
};

export type DocumentPortalItem = {
  documentTypeId: string;
  name: string;
  requirementLevel: "REQUIRED" | "OPTIONAL";
  status: DocumentPortalItemStatus;
  /** True only for MISSING / REJECTED items while the link accepts uploads. */
  canUpload: boolean;
  /** Student-safe reason; only present for REJECTED items. */
  rejectionReason: string | null;
  uploadedFileName: string | null;
  uploadedAt: string | null;
  allowedExtensions: string[];
  maxFileSizeMb: number;
};

export type DocumentPortalView = {
  institutionName: string | null;
  applicationNumber: string;
  expiresAt: string;
  /** False once every in-scope document is received (view-only link). */
  uploadsOpen: boolean;
  requiredTotal: number;
  requiredReceived: number;
  items: DocumentPortalItem[];
};

export type DocumentPortalUploadResult = {
  documentTypeId: string;
  status: DocumentPortalItemStatus;
};

const REJECTION_REASON_MAX = 240;

/**
 * Staff reject reasons are free text. Only `rejection_reason` is ever shown
 * (never `remarks`/internal notes): collapse whitespace, drop control chars,
 * redact links/emails and bound the length.
 */
export function safePortalRejectionReason(reason: string | null | undefined): string | null {
  if (typeof reason !== "string") return null;
  const cleaned = reason
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/https?:\/\/\S+/gi, "[link removed]")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email removed]")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.length > REJECTION_REASON_MAX
    ? `${cleaned.slice(0, REJECTION_REASON_MAX - 1).trimEnd()}…`
    : cleaned;
}

/** Students may only add a first file or replace a rejected one. */
export function canStudentUploadForStatus(status: DocumentPortalItemStatus): boolean {
  return status === "MISSING" || status === "REJECTED";
}

const MIME_EXTENSIONS: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
};

export function portalAllowedExtensions(mimeTypes: readonly string[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const mime of mimeTypes ?? []) {
    for (const ext of MIME_EXTENSIONS[mime] ?? []) out.add(ext);
  }
  return Array.from(out);
}

/** Ordered: required first, then optional; stable within a group. */
export function sortPortalItems<T extends { requirementLevel: string; name: string }>(items: T[]) {
  return [...items].sort((a, b) => {
    if (a.requirementLevel !== b.requirementLevel) {
      return a.requirementLevel === "REQUIRED" ? -1 : 1;
    }
    return 0;
  });
}
