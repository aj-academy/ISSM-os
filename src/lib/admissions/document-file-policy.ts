/**
 * Shared admissions upload file policy (pure, no I/O).
 * Used by staff application documents and public form FILE_UPLOAD answers so
 * both paths enforce the same sniffing, extension and size rules.
 */
import { AppError } from "@/lib/errors/app-error";

export const ADMISSION_UPLOAD_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
] as const;

export const ADMISSION_UPLOAD_SAFE_EXTENSIONS: Record<string, string[]> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
};

export function sanitizeAdmissionFileName(name: string) {
  const base = name.replace(/[/\\]/g, "_").replace(/[^\w.\- ()[\]]+/g, "_").trim();
  const cleaned = base.replace(/^\.+/, "") || "document";
  return cleaned.slice(0, 180);
}

export function admissionFileExtension(fileName: string) {
  const idx = fileName.lastIndexOf(".");
  if (idx < 0) return "";
  return fileName.slice(idx).toLowerCase();
}

export function sniffAdmissionMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "application/pdf";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  return null;
}

/**
 * Validates size, content sniffing, declared type and extension.
 * Returns the sniffed/accepted MIME type or throws a VALIDATION_ERROR.
 */
export function validateAdmissionUpload(input: {
  fileName: string;
  declaredType: string;
  fileSize: number;
  buffer: ArrayBuffer;
  allowedMimeTypes: readonly string[];
  maxFileSizeMb: number;
  /** Reject files whose magic bytes are not a recognised PDF/JPEG/PNG (use for anonymous uploads). */
  requireSniffedContent?: boolean;
}) {
  const allowed =
    input.allowedMimeTypes.length > 0
      ? input.allowedMimeTypes
      : ADMISSION_UPLOAD_ALLOWED_MIME_TYPES;
  const maxMb = Math.max(1, input.maxFileSizeMb);
  const maxBytes = maxMb * 1024 * 1024;
  if (input.fileSize <= 0 || input.buffer.byteLength <= 0) {
    throw new AppError("VALIDATION_ERROR", "Uploaded file is empty.");
  }
  if (input.fileSize > maxBytes || input.buffer.byteLength > maxBytes) {
    throw new AppError("VALIDATION_ERROR", `File exceeds the maximum size of ${maxMb} MB.`);
  }

  const sniffed = sniffAdmissionMime(new Uint8Array(input.buffer.slice(0, 16)));
  const declared = (input.declaredType || "").toLowerCase();
  const mime =
    sniffed ?? (!input.requireSniffedContent && allowed.includes(declared) ? declared : null);
  if (!mime || !allowed.includes(mime)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only PDF, JPEG, and PNG files configured for this document type are allowed.",
    );
  }
  if (
    declared &&
    declared !== mime &&
    !(mime === "image/jpeg" && (declared === "image/jpg" || declared === "image/pjpeg"))
  ) {
    throw new AppError("VALIDATION_ERROR", "Declared file type does not match file contents.");
  }

  const ext = admissionFileExtension(input.fileName);
  const allowedExt = ADMISSION_UPLOAD_SAFE_EXTENSIONS[mime] ?? [];
  if (!allowedExt.includes(ext)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `File extension must be one of: ${allowedExt.join(", ")}.`,
    );
  }

  return mime;
}
