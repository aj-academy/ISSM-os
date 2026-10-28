import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { purgeExpiredMonitoringSnapshots } from "@/server/services/admissions/assessment-monitoring-cleanup";

export const dynamic = "force-dynamic";

/**
 * Idempotent physical deletion of expired Assessment Center monitoring stills.
 * CRON_SECRET only. Requires ADMISSIONS_MONITORING_SNAPSHOT_CLEANUP_ENABLED=true
 * after an approved retention policy. Academic records and audits are preserved.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const summary = await purgeExpiredMonitoringSnapshots({ limit: 100 });
    return NextResponse.json({ ok: true, ...summary });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
