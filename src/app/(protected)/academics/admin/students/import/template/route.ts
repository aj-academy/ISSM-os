import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { requireAcademicRole } from "@/server/authz/modules";
import {
  getStudentImportTemplateCsv,
  getStudentImportTemplateXlsx,
} from "@/server/services/imports/student-template";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireAcademicRole(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
    const url = new URL(request.url);
    const format = (url.searchParams.get("format") ?? "xlsx").toLowerCase();
    if (format === "csv") {
      const csv = await getStudentImportTemplateCsv();
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="ISSM_Student_Bulk_Import_Template.csv"',
          "Cache-Control": "no-store",
        },
      });
    }
    const bytes = await getStudentImportTemplateXlsx();
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":
          'attachment; filename="ISSM_Student_Bulk_Import_Template.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
