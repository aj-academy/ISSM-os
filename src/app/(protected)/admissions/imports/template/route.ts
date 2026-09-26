import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  getLeadImportTemplateCsv,
  getLeadImportTemplateXlsx,
} from "@/server/services/admissions/lead-import";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  await guardAdmissionsStaffRoute();
  try {
    const url = new URL(request.url);
    const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
    if (format === "xlsx" || format === "xls") {
      const bytes = await getLeadImportTemplateXlsx();
      return new NextResponse(Buffer.from(bytes), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="lead-import-template.xlsx"',
          "Cache-Control": "no-store",
        },
      });
    }
    const csv = getLeadImportTemplateCsv();
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="lead-import-template.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
