import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import { listOwnNotificationsPaginated } from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!isNotificationsEnabled()) {
    return NextResponse.json(
      { ok: true, enabled: false, items: [], unreadCount: 0, total: 0, page: 1, pageSize: 20, hasMore: false },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }
  try {
    const url = new URL(request.url);
    const filter = url.searchParams.get("filter") === "unread" ? "unread" : "all";
    const pageRaw = Number(url.searchParams.get("page") ?? "1");
    const limitRaw = Number(url.searchParams.get("limit") ?? "20");
    const result = await listOwnNotificationsPaginated({
      filter,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      pageSize: Number.isFinite(limitRaw) ? limitRaw : 20,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}
