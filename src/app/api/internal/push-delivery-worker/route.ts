import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { processPendingPushDeliveries } from "@/server/services/notifications/push-dispatcher";

export const dynamic = "force-dynamic";

/**
 * Bounded Web Push fanout worker.
 * Protected strictly by CRON_SECRET bearer auth. Never callable by browser clients.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const summary = await processPendingPushDeliveries({ limit: 50 });
    return NextResponse.json({ ok: true, ...summary });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
