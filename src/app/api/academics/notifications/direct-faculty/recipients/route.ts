import { NextResponse } from "next/server";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { parseUuid } from "@/lib/ids/uuid";
import { requireActiveUser } from "@/server/authz/require-user";
import { listAuthorizedDirectFacultyRecipients } from "@/server/services/notifications/direct-faculty";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireActiveUser();
    const { searchParams } = new URL(request.url);
    const rawCampusId = searchParams.get("campusId");
    const campusId = rawCampusId == null || rawCampusId.trim() === "" ? null : parseUuid(rawCampusId);
    if (rawCampusId != null && rawCampusId.trim() !== "" && !campusId) {
      throw new AppError("VALIDATION_ERROR", "Invalid campus filter.");
    }
    const recipients = await listAuthorizedDirectFacultyRecipients(campusId);
    return NextResponse.json({ recipients }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json(
      { error: safe.message, code: safe.code },
      { status: safe.httpStatus },
    );
  }
}
