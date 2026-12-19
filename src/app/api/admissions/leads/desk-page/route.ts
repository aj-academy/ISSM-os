import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Lead Desk page window (JSON) — Go / Next / Prev / search without RSC remount.
 * Authz + tenant isolation stay inside listLeads → requireAdmissionsUser.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { listLeads } = await import("@/server/services/admissions/leads");
    const result = await listLeads(body);
    const last = result.rows[result.rows.length - 1];
    return NextResponse.json(
      {
        ok: true as const,
        rows: result.rows,
        total: result.total,
        totalExact: Boolean(result.totalExact),
        page: result.page,
        pageSize: result.pageSize,
        nextCursor:
          last?.created_at && last?.id
            ? { createdAt: last.created_at, id: last.id }
            : null,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Lead Desk desk-page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json(
      {
        ok: false as const,
        code: safe.code,
        message: safe.message,
        rows: [],
        total: 0,
        page: 1,
        pageSize: 50,
        nextCursor: null,
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
