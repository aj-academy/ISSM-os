import { NextResponse } from "next/server";
import { z } from "zod";
import { toSafeClientError } from "@/lib/errors/app-error";
import { isWebPushEnabled } from "@/lib/notifications/v1-config";
import {
  isNotificationsEnabledForCurrentUser,
  registerOwnPushSubscription,
} from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const subscribeSchema = z.object({
  deviceId: z.string().min(8).max(128),
  deviceLabel: z.string().min(1).max(80),
  platform: z.enum(["DESKTOP_WEB", "ANDROID_WEB", "IOS_PWA", "WEB", "OTHER"]).default("WEB"),
  userAgentSummary: z.string().max(160).optional().nullable(),
  subscription: z.object({
    endpoint: z.string().url().max(2048),
    keys: z.object({
      p256dh: z.string().min(16).max(512),
      auth: z.string().min(8).max(256),
    }),
  }),
});

export async function POST(request: Request) {
  if (!isWebPushEnabled()) {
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
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: "Invalid push subscription payload." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const device = await registerOwnPushSubscription({
      deviceId: parsed.data.deviceId,
      deviceLabel: parsed.data.deviceLabel,
      platform: parsed.data.platform,
      userAgentSummary: parsed.data.userAgentSummary ?? null,
      endpoint: parsed.data.subscription.endpoint,
      p256dh: parsed.data.subscription.keys.p256dh,
      authSecret: parsed.data.subscription.keys.auth,
    });
    return NextResponse.json({ ok: true, device }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (error) {
    const safe = toSafeClientError(error);
    const status =
      safe.code === "UNAUTHENTICATED"
        ? 401
        : safe.code === "FORBIDDEN"
          ? 403
          : safe.code === "VALIDATION_ERROR"
            ? 400
            : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}
