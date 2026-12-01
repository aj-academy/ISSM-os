import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/** Deferred Duplicate Inbox KPI badges — keeps first paint off the 6× COUNT fan-out. */
export async function GET() {
  try {
    const { countDuplicateInboxQueues } = await import(
      "@/server/services/admissions/lead-duplicate-inbox"
    );
    const counts = await countDuplicateInboxQueues();
    return NextResponse.json(
      { ok: true as const, counts },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Duplicate Inbox queue-counts API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json(
      {
        ok: false as const,
        message: safe.message,
        counts: null,
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
