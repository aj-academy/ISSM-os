import "server-only";

import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { logger } from "@/lib/logger/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Internal scheduled reconciliation endpoint for overdue MET attempts.
 * Authenticated strictly via CRON_SECRET Bearer header.
 */
export async function POST(request: Request) {
  const expectedSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!expectedSecret || !token || token !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const service = createServiceRoleClient();
    const { data, error } = await service.rpc("admissions_met_reconcile_overdue_attempts", {
      p_limit: 200,
    });
    if (error) {
      logger.error("MET overdue reconciliation RPC failed", { code: error.code ?? "UNKNOWN" });
      return NextResponse.json({ ok: false, error: "RECONCILIATION_FAILED" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, result: data }, { status: 200 });
  } catch (err) {
    logger.error("MET overdue reconciliation crashed", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return NextResponse.json({ ok: false, error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
