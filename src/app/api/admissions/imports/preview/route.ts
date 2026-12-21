import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { ImportColumnMapping } from "@/lib/admissions/import-column-mapping";
import {
  previewLeadImport,
  previewLeadImportFromStorage,
} from "@/server/services/admissions/lead-import";
import type {
  AdmissionLeadImportAssignmentStrategy,
  AdmissionLeadSource,
} from "@/types/admissions";

export const dynamic = "force-dynamic";
/** Large bulk previews can take a while after the file finishes transferring. */
export const maxDuration = 120;

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };
const IMPORTS_PATH = "/admissions/imports";
const LEADS_PATH = "/admissions/leads";

/**
 * Bulk lead-import preview supporting both:
 * - FormData + fetch (files <= 3.5 MB) with real XHR upload progress, and
 * - JSON `{ storagePath, fileName }` after direct signed-URL upload to private
 *   Supabase Storage (files up to 25 MB / 20,000 rows, bypassing serverless body limits).
 */
export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    let summary;

    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => null)) as {
        storagePath?: unknown;
        fileName?: unknown;
        contentType?: unknown;
        fixedSource?: unknown;
        assignmentStrategy?: unknown;
        fixedAssigneeUserId?: unknown;
        columnMapping?: ImportColumnMapping | null;
        discardOptionalWarnings?: unknown;
      } | null;

      if (
        !body ||
        typeof body.storagePath !== "string" ||
        body.storagePath.trim().length === 0 ||
        typeof body.fileName !== "string" ||
        body.fileName.trim().length === 0
      ) {
        return NextResponse.json(
          { ok: false as const, message: "Choose a CSV, XLS, or XLSX file to upload." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }

      const fixedSource =
        typeof body.fixedSource === "string" && body.fixedSource.length > 0
          ? (body.fixedSource as AdmissionLeadSource)
          : null;
      const assignmentStrategyRaw = String(body.assignmentStrategy ?? "COUNSELLOR_COLUMN");
      const assignmentStrategy = (
        ["UNASSIGNED", "FIXED_STAFF", "COUNSELLOR_COLUMN"].includes(assignmentStrategyRaw)
          ? assignmentStrategyRaw
          : "COUNSELLOR_COLUMN"
      ) as AdmissionLeadImportAssignmentStrategy;
      const fixedAssigneeUserId =
        typeof body.fixedAssigneeUserId === "string" && body.fixedAssigneeUserId.trim().length > 0
          ? body.fixedAssigneeUserId.trim()
          : null;

      summary = await previewLeadImportFromStorage({
        storagePath: body.storagePath,
        fileName: body.fileName,
        contentType: typeof body.contentType === "string" ? body.contentType : null,
        fixedSource,
        columnMapping: body.columnMapping ?? null,
        assignmentStrategy,
        fixedAssigneeUserId,
        discardOptionalWarnings: body.discardOptionalWarnings === true,
      });
    } else {
      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File) || file.size === 0) {
        return NextResponse.json(
          { ok: false as const, message: "Choose a CSV, XLS, or XLSX file to upload." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }

      const fixedSourceRaw = formData.get("fixedSource");
      const fixedSource =
        typeof fixedSourceRaw === "string" && fixedSourceRaw.length > 0
          ? (fixedSourceRaw as AdmissionLeadSource)
          : null;
      const assignmentStrategyRaw = String(formData.get("assignmentStrategy") ?? "COUNSELLOR_COLUMN");
      const assignmentStrategy = (
        ["UNASSIGNED", "FIXED_STAFF", "COUNSELLOR_COLUMN"].includes(assignmentStrategyRaw)
          ? assignmentStrategyRaw
          : "COUNSELLOR_COLUMN"
      ) as AdmissionLeadImportAssignmentStrategy;
      const fixedAssigneeUserId = String(formData.get("fixedAssigneeUserId") ?? "").trim() || null;
      const mappingRaw = String(formData.get("columnMappingJson") ?? "").trim();
      let columnMapping: ImportColumnMapping | null = null;
      if (mappingRaw) {
        columnMapping = JSON.parse(mappingRaw) as ImportColumnMapping;
      }

      summary = await previewLeadImport(file, {
        fixedSource,
        columnMapping,
        assignmentStrategy,
        fixedAssigneeUserId,
        discardOptionalWarnings: formData.get("discardOptionalWarnings") === "true",
      });
    }

    revalidatePath(IMPORTS_PATH);
    revalidatePath(LEADS_PATH);
    revalidatePath("/admissions/dashboard");
    revalidatePath(`${IMPORTS_PATH}/${summary.batchId}`);

    const needsReview =
      summary.needsReviewRows > 0 ? `, ${summary.needsReviewRows} need review` : "";
    return NextResponse.json(
      {
        ok: true as const,
        message: `Previewed ${summary.totalRows} row(s): ${summary.validRows} ready, ${summary.duplicateRows} duplicates${needsReview}, ${summary.invalidRows} invalid.`,
        batchId: summary.batchId,
        totalRows: summary.totalRows,
        validRows: summary.validRows,
        duplicateRows: summary.duplicateRows,
        needsReviewRows: summary.needsReviewRows,
        invalidRows: summary.invalidRows,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import preview API failed", {
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      });
    }
    const status =
      safe.code === "UNAUTHENTICATED"
        ? 401
        : safe.code === "FORBIDDEN"
          ? 403
          : safe.code === "VALIDATION_ERROR"
            ? 400
            : safe.code === "CONFLICT"
              ? 409
              : 500;
    return NextResponse.json(
      {
        ok: false as const,
        message: safe.message,
        fieldErrors: safe.fieldErrors,
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
