import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { processClaimedJobs } from "@/server/services/admissions/communications/worker";

export const dynamic = "force-dynamic";

/**
 * Bounded pass for Admissions communication jobs (PENDING / retryable FAILED /
 * stale PROCESSING). CRON_SECRET only.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const summary = await processClaimedJobs({ limit: 25 });
    return NextResponse.json({ ok: true, ...summary });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
