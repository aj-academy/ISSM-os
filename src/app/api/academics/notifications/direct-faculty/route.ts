import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { requireActiveUser } from "@/server/authz/require-user";
import {
  listSentDirectFacultyNotifications,
  sendDirectFacultyNotification,
} from "@/server/services/notifications/direct-faculty";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireActiveUser();
    const { searchParams } = new URL(request.url);
    const rawLimit = Number(searchParams.get("limit") ?? 25);
    const history = await listSentDirectFacultyNotifications(rawLimit);
    return NextResponse.json({ items: history }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json(
      { error: safe.message, code: safe.code },
      { status: safe.httpStatus },
    );
  }
}

export async function POST(request: Request) {
  try {
    await requireActiveUser();
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid request payload.", code: "VALIDATION_ERROR" },
        { status: 400 },
      );
    }

    const result = await sendDirectFacultyNotification({
      selectionMode: body.selectionMode,
      facultyProfileIds: body.facultyProfileIds,
      title: body.title,
      message: body.message,
      ctaPath: body.ctaPath,
      idempotencyKey: body.idempotencyKey,
      campusId: body.campusId,
    });

    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json(
      { error: safe.message, code: safe.code },
      { status: safe.httpStatus },
    );
  }
}
