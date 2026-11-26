import { NextResponse } from "next/server";
import { z } from "zod";
import { toSafeClientError } from "@/lib/errors/app-error";
import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import {
  deleteOwnPushDevice,
  isNotificationsEnabledForCurrentUser,
  listOwnPushDevices,
  toggleOwnPushDevice,
} from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const patchSchema = z.object({
  deviceId: z.string().min(8).max(128),
  enabled: z.boolean(),
});

const deleteSchema = z.object({
  deviceId: z.string().min(8).max(128),
});

export async function GET() {
  if (!isNotificationsEnabled()) {
    return NextResponse.json(
      { ok: true, enabled: false, devices: [] },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }
  try {
    if (!(await isNotificationsEnabledForCurrentUser({ throwAuthErrors: true }))) {
      return NextResponse.json(
        { ok: true, enabled: false, devices: [] },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }
    const devices = await listOwnPushDevices();
    return NextResponse.json(
      { ok: true, enabled: true, devices },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    const status = safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json({ ok: false, message: safe.message }, { status, headers: NO_STORE_HEADERS });
  }
}

export async function PATCH(request: Request) {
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
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: "Invalid device update payload." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    await toggleOwnPushDevice(parsed.data);
    const devices = await listOwnPushDevices();
    return NextResponse.json({ ok: true, devices }, { status: 200, headers: NO_STORE_HEADERS });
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

export async function DELETE(request: Request) {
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
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, message: "Invalid device identifier." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    await deleteOwnPushDevice(parsed.data.deviceId);
    const devices = await listOwnPushDevices();
    return NextResponse.json({ ok: true, devices }, { status: 200, headers: NO_STORE_HEADERS });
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
