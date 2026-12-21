import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  exportLeadImportDuplicateCsv,
  exportLeadImportRejectedCsv,
  exportLeadImportReviewCsv,
} from "@/server/services/admissions/lead-import";

export async function GET(request: Request, { params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params;
  const kind = new URL(request.url).searchParams.get("kind");
  const cacheControl = { "Cache-Control": "private, no-store" };
  try {
    if (kind !== "invalid" && kind !== "duplicates" && kind !== "review") {
      throw new AppError("VALIDATION_ERROR", "Choose an import export type.");
    }
    const csv = await (kind === "invalid" ? exportLeadImportRejectedCsv : kind === "review" ? exportLeadImportReviewCsv : exportLeadImportDuplicateCsv)(batchId);
    return new Response(csv, {
      headers: {
        ...cacheControl,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lead-import-${kind}-${batchId.slice(0, 8)}.csv"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error("Admissions lead import export failed", { batchId, kind });
    return Response.json({ message: safe.message }, { status: safe.httpStatus, headers: cacheControl });
  }
}
