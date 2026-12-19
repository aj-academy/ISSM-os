import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  type AdmissionDateRangePreset,
  resolveDateRangePreset,
} from "@/lib/admissions/date-range-presets";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Duplicate Inbox page window (JSON) — Go / Next / Prev / search without full RSC remount.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { listDuplicateInbox } = await import(
      "@/server/services/admissions/lead-duplicate-inbox"
    );
    const page = Math.max(1, Number(body.page ?? 1) || 1);
    const pageSizeRaw = Math.max(1, Number(body.pageSize ?? 25) || 25);
    const pageSize = [10, 20, 25, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 25;
    const fromParam = typeof body.from === "string" ? body.from.trim() : "";
    const toParam = typeof body.to === "string" ? body.to.trim() : "";
    const presetRaw = typeof body.preset === "string" ? body.preset.trim() : "";
    const preset = (
      presetRaw || (fromParam || toParam ? "CUSTOM" : "LAST_30_DAYS")
    ) as AdmissionDateRangePreset;
    const resolvedRange = resolveDateRangePreset(
      preset,
      fromParam || null,
      toParam || null,
      new Date(),
      null,
    );

    const result = await listDuplicateInbox({
      page,
      pageSize,
      search: typeof body.search === "string" ? body.search.trim() || undefined : undefined,
      status: typeof body.status === "string" ? body.status : "ALL",
      duplicateType: typeof body.duplicateType === "string" ? body.duplicateType : "ALL",
      from: resolvedRange.from ?? undefined,
      to: resolvedRange.to ?? undefined,
    });

    return NextResponse.json(
      {
        ok: true as const,
        rows: result.rows,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Duplicate Inbox inbox-page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json(
      {
        ok: false as const,
        message: safe.message,
        rows: [],
        total: 0,
        page: 1,
        pageSize: 25,
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
