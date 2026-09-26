import { NextResponse } from "next/server";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { MODULE_LOGIN } from "@/lib/modules/paths";
import { exportPlacementReportCsv } from "@/server/services/placement/reports-export";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const result = await exportPlacementReportCsv(url.searchParams);
    return new NextResponse(result.csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      return NextResponse.redirect(new URL(MODULE_LOGIN.PLACEMENTS, request.url));
    }
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
