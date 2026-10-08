import {
  PLACEMENT_DOCUMENTS_BUCKET,
  PLACEMENT_JD_PDF_MAX_BYTES,
  PLACEMENT_JD_PDF_MIME,
} from "@/types/placement";

export function sanitizePlacementJdFileName(name: string) {
  const base = name.replace(/[^\w.\-()+ ]+/g, "_").trim();
  const clipped = (base || "job-description.pdf").slice(0, 180);
  return clipped.toLowerCase().endsWith(".pdf") ? clipped : `${clipped}.pdf`;
}

export function buildPlacementJdStoragePath(input: {
  institutionId: string;
  driveId: string;
  fileName: string;
}) {
  return [
    input.institutionId,
    "drives",
    input.driveId,
    "jd",
    sanitizePlacementJdFileName(input.fileName),
  ].join("/");
}

export function validatePlacementJdPdfUpload(input: {
  fileName: string;
  mimeType: string;
  byteSize: number;
}): { ok: true } | { ok: false; message: string } {
  const fileName = input.fileName.trim();
  if (!fileName) {
    return { ok: false, message: "Choose a PDF file." };
  }
  if (!fileName.toLowerCase().endsWith(".pdf")) {
    return { ok: false, message: "Upload a PDF file only." };
  }
  if (input.mimeType !== PLACEMENT_JD_PDF_MIME && input.mimeType !== "application/x-pdf") {
    return { ok: false, message: "Upload a PDF file only." };
  }
  if (!Number.isFinite(input.byteSize) || input.byteSize <= 0) {
    return { ok: false, message: "The selected PDF is empty." };
  }
  if (input.byteSize > PLACEMENT_JD_PDF_MAX_BYTES) {
    return { ok: false, message: "PDF must be 10 MB or smaller." };
  }
  return { ok: true };
}

export function assertPlacementJdStorageTarget(input: {
  bucket: string;
  path: string;
  institutionId: string;
  driveId: string;
}) {
  if (input.bucket !== PLACEMENT_DOCUMENTS_BUCKET) {
    throw new Error("PLACEMENT_JD_BUCKET_REJECTED");
  }
  const expectedPrefix = `${input.institutionId}/drives/${input.driveId}/jd/`;
  if (!input.path.startsWith(expectedPrefix) || input.path.includes("..")) {
    throw new Error("PLACEMENT_JD_PATH_REJECTED");
  }
}
