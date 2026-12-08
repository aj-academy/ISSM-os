import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { processPendingIntakeReceipts } from "@/server/services/admissions/lead-intake";

export const dynamic = "force-dynamic";

/**
 * Bounded automatic pass for admissions intake receipts only:
 * RECEIVED (> 60 s), FAILED / PROVIDER_ERROR / RATE_LIMITED below the attempt
 * cap, and stale PROCESSING claims.
 *
 * Vendor acknowledgement email sending is intentionally NOT invoked here so
 * enabling intake recovery cannot trigger outbound vendor emails. Use
 * `/api/internal/admissions-vendor-ack-worker` for that queue (gated separately).
 *
 * Auth: CRON_SECRET bearer only.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const intake = await processPendingIntakeReceipts({ limit: 25 });
    return NextResponse.json({
      ok: true,
      intake,
      acknowledgements: {
        ok: true,
        processed: 0,
        sent: 0,
        failed: 0,
        skipped: 0,
        message: "Vendor acknowledgement skipped on intake-only worker.",
      },
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
