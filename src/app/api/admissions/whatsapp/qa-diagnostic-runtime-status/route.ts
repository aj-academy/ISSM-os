import { NextResponse } from "next/server";
import { isAppError } from "@/lib/errors/app-error";
import { getWhatsAppQaDiagnosticRuntimeStatus } from "@/server/services/admissions/communications/whatsapp-qa-diagnostic-runtime-status";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * QA-only read-only probe: diagnostic-only mode + allowlist count + kill switch.
 * Lead Ops Admin/Manager session required. Never mutates. Never returns recipients/secrets.
 * Production / non-QA deployments return 404.
 */
export async function GET() {
  try {
    const status = await getWhatsAppQaDiagnosticRuntimeStatus();
    return NextResponse.json(status, {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch (error) {
    if (isAppError(error)) {
      const status =
        error.code === "UNAUTHENTICATED"
          ? 401
          : error.code === "FORBIDDEN"
            ? 403
            : error.code === "NOT_FOUND"
              ? 404
              : 500;
      return NextResponse.json({ error: error.safeMessage }, { status });
    }
    return NextResponse.json({ error: "Runtime status unavailable." }, { status: 500 });
  }
}
