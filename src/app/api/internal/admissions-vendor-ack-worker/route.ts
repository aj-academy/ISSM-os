import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { processVendorAcknowledgementQueue } from "@/server/services/admissions/vendor-acknowledgements";

export const dynamic = "force-dynamic";

/**
 * Bounded pass for vendor acknowledgement emails + batch finalize / backlog alert.
 * Separated from the intake recovery worker so intake reclaim cannot send mail.
 *
 * Auth: CRON_SECRET bearer only.
 */
export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    let acknowledgements: Awaited<ReturnType<typeof processVendorAcknowledgementQueue>>;
    try {
      acknowledgements = await processVendorAcknowledgementQueue({ limit: 25 });
    } catch {
      acknowledgements = {
        ok: false,
        processed: 0,
        sent: 0,
        failed: 0,
        skipped: 0,
        message: "Vendor acknowledgement worker failed.",
      };
    }

    let batchFinalize: { scanned: number; queued: number } = { scanned: 0, queued: 0 };
    let ackBacklog: { institutions: number } = { institutions: 0 };
    try {
      const {
        finalizePendingVendorBatchAcknowledgements,
        scanVendorAckBacklogAndAlert,
      } = await import("@/server/services/admissions/vendor-acknowledgements");
      batchFinalize = await finalizePendingVendorBatchAcknowledgements({ limit: 25 });
      ackBacklog = await scanVendorAckBacklogAndAlert();
    } catch {
      // Best-effort operational passes; acknowledgement worker already ran.
    }

    return NextResponse.json({
      ok: true,
      acknowledgements,
      batchFinalize,
      ackBacklog,
    });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
