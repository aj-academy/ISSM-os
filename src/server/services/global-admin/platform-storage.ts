import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { ACADEMIC_DOCUMENTS_BUCKET } from "@/types/academic-documents";
import { ADMISSION_DOCUMENTS_BUCKET } from "@/types/admissions";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

/**
 * STORAGE BACKEND FOUND: YES
 * BUCKETS: academic-documents, admission-documents (no placement documents bucket)
 * SIZE METADATA: AVAILABLE via file_size_bytes on academic_documents + admission_application_documents
 * MODULE CLASSIFICATION: RELIABLE for Academics + Admissions; Placements NOT RELIABLE (no file table/bucket)
 * DATABASE STORAGE: NOT AVAILABLE — omitted (File Storage only)
 */

export type PlatformStorageOverviewDto = {
  totals: {
    fileStorageBytes: number;
    documentsBytes: number;
    imagesBytes: number;
    otherBytes: number;
    fileCount: number;
  };
  byModule: {
    academics: { bytes: number; fileCount: number } | null;
    admissions: { bytes: number; fileCount: number } | null;
    placements: { bytes: number; fileCount: number } | null;
    platform: { bytes: number; fileCount: number };
  };
  buckets: Array<{
    id?: string;
    name: string;
    purpose: string;
    privacy: string;
    fileCount: number;
    usedStorageBytes: number;
  }>;
};

export type PlatformStorageFileRow = Record<string, unknown> & {
  id: string;
  downloadAllowed?: boolean;
  downloadUrl?: string;
};

export type PlatformStorageFilesListResult = {
  items: PlatformStorageFileRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type SizeRow = { file_size_bytes: number | null; mime_type: string | null };

function classifyMime(mime: string | null | undefined): "documents" | "images" | "other" {
  if (!mime) return "other";
  if (mime.startsWith("image/")) return "images";
  if (mime === "application/pdf" || mime.includes("document") || mime.includes("text/")) {
    return "documents";
  }
  return "other";
}

function sumSizes(rows: SizeRow[]) {
  let bytes = 0;
  let documentsBytes = 0;
  let imagesBytes = 0;
  let otherBytes = 0;
  for (const row of rows) {
    const size = Number(row.file_size_bytes ?? 0);
    if (!Number.isFinite(size) || size <= 0) continue;
    bytes += size;
    const kind = classifyMime(row.mime_type);
    if (kind === "documents") documentsBytes += size;
    else if (kind === "images") imagesBytes += size;
    else otherBytes += size;
  }
  return { bytes, documentsBytes, imagesBytes, otherBytes, fileCount: rows.length };
}

/** Fetch size metadata only (no object download). Caps at 5k rows per source for safety. */
async function loadSizeMetadata(
  table: "academic_documents" | "admission_application_documents",
): Promise<SizeRow[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from(table)
    .select("file_size_bytes, mime_type")
    .limit(5000);
  if (error) {
    logger.error("Storage size metadata load failed", { table, code: error.code });
    return [];
  }
  return (data ?? []).map((row) => ({
    file_size_bytes: Number(row.file_size_bytes ?? 0),
    mime_type: typeof row.mime_type === "string" ? row.mime_type : null,
  }));
}

export async function getPlatformStorageOverview(): Promise<PlatformStorageOverviewDto> {
  await requireGlobalSuperAdmin();

  const [academicRows, admissionRows] = await Promise.all([
    loadSizeMetadata("academic_documents"),
    loadSizeMetadata("admission_application_documents"),
  ]);

  const academics = sumSizes(academicRows);
  const admissions = sumSizes(admissionRows);
  const totals = {
    fileStorageBytes: academics.bytes + admissions.bytes,
    documentsBytes: academics.documentsBytes + admissions.documentsBytes,
    imagesBytes: academics.imagesBytes + admissions.imagesBytes,
    otherBytes: academics.otherBytes + admissions.otherBytes,
    fileCount: academics.fileCount + admissions.fileCount,
  };

  return {
    totals,
    byModule: {
      academics: { bytes: academics.bytes, fileCount: academics.fileCount },
      admissions: { bytes: admissions.bytes, fileCount: admissions.fileCount },
      placements: null,
      platform: { bytes: 0, fileCount: 0 },
    },
    buckets: [
      {
        name: ACADEMIC_DOCUMENTS_BUCKET,
        purpose: "Academic Documents",
        privacy: "Private",
        fileCount: academics.fileCount,
        usedStorageBytes: academics.bytes,
      },
      {
        name: ADMISSION_DOCUMENTS_BUCKET,
        purpose: "Admissions Documents",
        privacy: "Private",
        fileCount: admissions.fileCount,
        usedStorageBytes: admissions.bytes,
      },
    ],
  };
}

export async function listPlatformStorageFiles(input: {
  page?: number;
  pageSize?: number;
  q?: string;
}): Promise<PlatformStorageFilesListResult> {
  await requireGlobalSuperAdmin();
  const safePage = Math.max(1, input.page ?? 1);
  const safeSize = Math.min(Math.max(input.pageSize ?? 20, 1), 50);
  const supabase = await createAuthenticatedServerClient();

  const [academic, admission] = await Promise.all([
    supabase
      .from("academic_documents")
      .select(
        "id, original_file_name, mime_type, file_size_bytes, category, status, created_at, storage_path, owner_type",
      )
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("admission_application_documents")
      .select(
        "id, original_file_name, mime_type, file_size_bytes, document_status, created_at, storage_path, storage_bucket",
      )
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  if (academic.error || admission.error) {
    logger.error("Storage file list failed", {
      academic: academic.error?.code,
      admission: admission.error?.code,
    });
    throw new AppError("INTERNAL_ERROR", "Unable to load storage usage.");
  }

  type Combined = PlatformStorageFileRow & { created_at?: string };
  const combined: Combined[] = [
    ...(academic.data ?? []).map((row) => ({
      id: `academic:${row.id}`,
      original_file_name: row.original_file_name,
      mime_type: row.mime_type,
      file_size_bytes: row.file_size_bytes,
      category: row.category,
      moduleLabel: "Academics",
      status: row.status,
      created_at: row.created_at,
      storage_path: row.storage_path,
      storage_bucket: ACADEMIC_DOCUMENTS_BUCKET,
      owner_type: row.owner_type,
      downloadAllowed: false,
    })),
    ...(admission.data ?? []).map((row) => ({
      id: `admissions:${row.id}`,
      original_file_name: row.original_file_name,
      mime_type: row.mime_type,
      file_size_bytes: row.file_size_bytes,
      category: row.document_status,
      moduleLabel: "Admissions",
      status: row.document_status,
      created_at: row.created_at,
      storage_path: row.storage_path,
      storage_bucket: row.storage_bucket ?? ADMISSION_DOCUMENTS_BUCKET,
      downloadAllowed: false,
    })),
  ];

  combined.sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

  const q = input.q?.trim().toLowerCase();
  const filtered = q
    ? combined.filter((row) => {
        const name = String(row.original_file_name ?? "").toLowerCase();
        const moduleLabel = String(row.moduleLabel ?? "").toLowerCase();
        const category = String(row.category ?? "").toLowerCase();
        return name.includes(q) || moduleLabel.includes(q) || category.includes(q);
      })
    : combined;

  const total = filtered.length;
  const from = (safePage - 1) * safeSize;
  const items = filtered.slice(from, from + safeSize);

  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeSize)),
  };
}
