import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createLeadImportStagingUploadUrl } from "@/server/services/admissions/lead-import";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Issues a short-lived signed upload URL into the private staging bucket so
 * Admissions bulk files up to 25 MB / 20,000 rows bypass serverless body limits.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      fileName?: unknown;
      fileSize?: unknown;
      contentType?: unknown;
    } | null;

    if (!body || typeof body.fileName !== "string" || typeof body.fileSize !== "number") {
      return NextResponse.json(
        { ok: false as const, message: "Provide fileName and fileSize to initialize upload." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const signed = await createLeadImportStagingUploadUrl({
      fileName: body.fileName,
      fileSize: body.fileSize,
      contentType: typeof body.contentType === "string" ? body.contentType : null,
    });

    return NextResponse.json(
      { ok: true as const, ...signed },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import upload-url API failed", {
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
            : 500;
    return NextResponse.json(
      { ok: false as const, message: safe.message },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
