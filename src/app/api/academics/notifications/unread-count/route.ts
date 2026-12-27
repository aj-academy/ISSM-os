import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { requireActiveUser } from "@/server/authz/require-user";
import { countOwnUnreadNotifications } from "@/server/services/notifications/inbox";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireActiveUser();
    const unreadCount = await countOwnUnreadNotifications();
    return NextResponse.json(
      { enabled: true, unreadCount },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json(
      { enabled: false, unreadCount: 0, message: safe.message },
      { status: safe.httpStatus, headers: { "Cache-Control": "no-store, private" } },
    );
  }
}
