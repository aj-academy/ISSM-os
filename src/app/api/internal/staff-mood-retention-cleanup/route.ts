import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { purgeExpiredStaffMoodCheckins } from "@/server/services/wellbeing/mood-retention-cleanup";

export const dynamic = "force-dynamic";

/**
 * Idempotent 30-day staff mood retention purge.
 * CRON_SECRET bearer only. Requires ISSM_STAFF_MOOD_RETENTION_CLEANUP_ENABLED=true.
 * Deletes only public.staff_mood_checkins via service-role purge RPC.
 * Does not enable the mood check-in UI feature flag.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const summary = await purgeExpiredStaffMoodCheckins({ limit: 500 });
    return NextResponse.json({ ok: true, ...summary });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
