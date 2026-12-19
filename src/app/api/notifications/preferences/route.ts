import { NextResponse } from "next/server";
import { z } from "zod";
import { toSafeClientError } from "@/lib/errors/app-error";
import {
  NOTIFICATION_CATEGORIES,
  isNotificationsEnabled,
} from "@/lib/notifications/v1-config";
import {
  isNotificationsEnabledForCurrentUser,
  listOwnNotificationPreferences,
  upsertOwnNotificationPreferences,
} from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const updateSchema = z.object({
  preferences: z
    .array(
      z.object({
        category: z.enum(NOTIFICATION_CATEGORIES),
        inAppEnabled: z.boolean(),
        pushEnabled: z.boolean(),
        nonCriticalEnabled: z.boolean(),
      }),
    )
    .max(20),
});

export async function GET() {
  if (!isNotificationsEnabled()) {
    return NextResponse.json(
      { ok: true, enabled: false, preferences: [] },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }
  try {
    if (!(await isNotificationsEnabledForCurrentUser({ throwAuthErrors: true }))) {
      return NextResponse.json(
        { ok: true, enabled: false, preferences: [] },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }
    const preferences = await listOwnNotificationPreferences();
    return NextResponse.json(
      { ok: true, enabled: true, preferences },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}

export async function PUT(request: Request) {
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
    const body = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: "Invalid preferences payload." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    const preferences = await upsertOwnNotificationPreferences(parsed.data.preferences);
    return NextResponse.json(
      { ok: true, preferences },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}
