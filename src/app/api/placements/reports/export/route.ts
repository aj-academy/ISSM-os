import { NextResponse } from "next/server";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { MODULE_LOGIN } from "@/lib/modules/paths";
import {
  exportPlacementReportCsv,
  exportPlacementReportWorkbook,
} from "@/server/services/placement/reports-export";

export const dynamic = "force-dynamic";

function attachment(body: BodyInit, contentType: string, filename: string) {
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
    if (format === "xlsx" || format === "all") {
      const workbook = await exportPlacementReportWorkbook(
        url.searchParams,
        format === "all" ? "all" : "current",
      );
      const bytes = Buffer.from(workbook.body);
      return attachment(bytes as unknown as BodyInit, workbook.contentType, workbook.filename);
    }
    const result = await exportPlacementReportCsv(url.searchParams);
    return attachment(result.csv, "text/csv; charset=utf-8", result.filename);
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      return NextResponse.redirect(new URL(MODULE_LOGIN.PLACEMENTS, request.url));
    }
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
