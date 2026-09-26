import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getLeadImportTemplateCsv } from "@/server/services/admissions/lead-import";

export const dynamic = "force-dynamic";

export async function GET() {
  // guardAdmissionsStaffRoute redirects unauthenticated/unauthorized requests itself.
  await guardAdmissionsStaffRoute();
  try {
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
