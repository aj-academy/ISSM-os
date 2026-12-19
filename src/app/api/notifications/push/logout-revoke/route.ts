import { NextResponse } from "next/server";
import { z } from "zod";
import { revokePushDeviceOnLogout } from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

const schema = z.object({
  deviceId: z.string().min(8).max(128),
});

/**
 * Called right before explicit logout on a browser/PWA device to stop future
 * server-side Web Push delivery to that user on this device.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (parsed.success) {
      await revokePushDeviceOnLogout(parsed.data.deviceId);
    }
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE_HEADERS });
  }
}
