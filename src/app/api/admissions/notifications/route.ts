import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { canCreateAdmissionsNotification } from "@/lib/admissions/admissions-notifications";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import {
  createAdmissionsNotification,
  listAdmissionsNotificationRecipients,
  listSentAdmissionsNotifications,
} from "@/server/services/admissions/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireAdmissionsUser();
    const canCreate = canCreateAdmissionsNotification(ctx.admissionsRole);
    if (!canCreate) {
      return NextResponse.json(
        { canCreate: false, recipients: [], sent: [] },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    const [recipients, sent] = await Promise.all([
      listAdmissionsNotificationRecipients(),
      listSentAdmissionsNotifications(30),
    ]);
    return NextResponse.json(
      { canCreate: true, recipients, sent },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await createAdmissionsNotification({
      title: body.title,
      message: body.message,
      priority: body.priority,
      audience: body.audience,
      recipientUserIds: body.recipientUserIds,
      ctaPath: body.ctaPath,
    });
    return NextResponse.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
