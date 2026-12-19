import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import {
  isNotificationsEnabledForCurrentUser,
  markAllOwnNotificationsReadV1,
} from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function POST() {
  if (!isNotificationsEnabled()) {
    return NextResponse.json(
      { ok: false, code: "FEATURE_DISABLED" },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }
  try {
    if (!(await isNotificationsEnabledForCurrentUser({ throwAuthErrors: true }))) {
      return NextResponse.json(
        { ok: false, code: "FEATURE_DISABLED" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    await markAllOwnNotificationsReadV1();
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}
