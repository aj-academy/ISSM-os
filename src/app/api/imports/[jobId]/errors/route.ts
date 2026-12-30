import { NextResponse } from "next/server";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { exportImportErrors } from "@/server/services/imports/export-errors";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  try {
    const { jobId } = await context.params;
    const format = new URL(_request.url).searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
    const result = await exportImportErrors(jobId, format);
    return new NextResponse(result.body, {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      return NextResponse.redirect(new URL("/academics/login", _request.url));
    }
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
