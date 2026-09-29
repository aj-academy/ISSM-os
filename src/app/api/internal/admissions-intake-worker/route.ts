import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { processPendingIntakeReceipts } from "@/server/services/admissions/lead-intake";

export const dynamic = "force-dynamic";

/**
 * Bounded automatic retry pass for Admissions intake receipts (RECEIVED,
 * FAILED, PROVIDER_ERROR, RATE_LIMITED, stale PROCESSING). CRON_SECRET only.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const summary = await processPendingIntakeReceipts({ limit: 25 });
    return NextResponse.json({ ok: true, ...summary });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
