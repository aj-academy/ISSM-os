import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import {
  parseNotificationDateOnly,
  parseNotificationDatePreset,
  parseNotificationSourceCode,
} from "@/lib/notifications/notification-filters";
import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import { requireActiveUser } from "@/server/authz/require-user";
import { countOwnUnreadNotifications, listOwnNotificationsPaginated } from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    await requireActiveUser();
    if (!isNotificationsEnabled()) {
      return NextResponse.json(
        { ok: true, enabled: false, items: [], unreadCount: 0, total: 0, page: 1, pageSize: 20, hasMore: false },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }
    const url = new URL(request.url);
    if (url.searchParams.get("view") === "count") {
      const counted = await countOwnUnreadNotifications();
      return NextResponse.json(
        { ok: true, enabled: counted.enabled, items: [], unreadCount: counted.unreadCount, total: 0, page: 1, pageSize: 0, hasMore: false },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }
    const filter = url.searchParams.get("filter") === "unread" ? "unread" : "all";
    const pageRaw = Number(url.searchParams.get("page") ?? "1");
    const limitRaw = Number(url.searchParams.get("limit") ?? "20");
    const skipTotal =
      url.searchParams.get("skipTotal") === "1" || url.searchParams.get("skipTotal") === "true";
    const datePreset = parseNotificationDatePreset(url.searchParams.get("datePreset"));
    const from = parseNotificationDateOnly(url.searchParams.get("from"));
    const to = parseNotificationDateOnly(url.searchParams.get("to"));
    const source = parseNotificationSourceCode(url.searchParams.get("source"));
    const result = await listOwnNotificationsPaginated({
      filter,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      pageSize: Number.isFinite(limitRaw) ? limitRaw : 20,
      skipTotal,
      datePreset,
      from,
      to,
      source,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}
