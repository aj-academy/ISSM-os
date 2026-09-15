import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/env/server";
import { runEmailWorker } from "@/server/services/email/worker";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isCronAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const result = await runEmailWorker();
  return NextResponse.json(
    {
      ok: result.ok,
      processed: result.processed,
      accepted: result.accepted,
      failed: result.failed,
      skipped: result.skipped,
    },
    { status: result.ok ? 200 : 503 },
  );
}

export async function GET(request: Request) {
  return POST(request);
}
