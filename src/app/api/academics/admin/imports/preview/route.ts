import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createImportPreview } from "@/server/services/imports/jobs";
import type { ImportJobType } from "@/types/people";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Dedicated multipart route handler for Student / Faculty bulk import preview.
 * Exempt from proxy.ts middleware refreshSession (under /api/academics/*),
 * avoiding double auth probes and concurrent token refresh races on upload.
 */
export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const type = String(formData.get("type") ?? "") as ImportJobType;
    const file = formData.get("file");

    if (type !== "STUDENT" && type !== "FACULTY") {
      return NextResponse.json(
        { ok: false, message: "Invalid import type." },
        { status: 400 },
      );
    }
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { ok: false, message: "Choose a CSV or XLSX file." },
        { status: 400 },
      );
    }

    const startedAt = Date.now();
    const result = await createImportPreview(type, file);
    const durationMs = Date.now() - startedAt;

    return NextResponse.json({
      ok: true,
      message: "Preview ready.",
      jobId: result.job.id,
      durationMs,
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Import preview API failed", { code: safe.code });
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
      { ok: false, message: safe.message },
      { status },
    );
  }
}
