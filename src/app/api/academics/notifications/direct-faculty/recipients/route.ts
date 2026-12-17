import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { listAuthorizedDirectFacultyRecipients } from "@/server/services/notifications/direct-faculty";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const campusId = searchParams.get("campusId")?.trim() || null;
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
