import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { processDomainEventBatch } from "@/server/services/admissions/communications/domain-event-worker";

export const dynamic = "force-dynamic";

/**
 * Bounded pass: mark stale imports, fire reminders, claim domain events,
 * enqueue communication jobs. Does not wait for delivery. CRON_SECRET only.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const summary = await processDomainEventBatch({ limit: 25 });
    return NextResponse.json({ ok: true, ...summary });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
