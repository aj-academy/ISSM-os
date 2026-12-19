import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import type { AdmissionDateRangePreset } from "@/lib/admissions/date-range-presets";
import { ADMISSION_DATE_RANGE_PRESETS } from "@/lib/admissions/date-range-presets";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

const PRESET_SET = new Set<string>(ADMISSION_DATE_RANGE_PRESETS);

function asPreset(value: unknown): AdmissionDateRangePreset {
  if (typeof value === "string" && PRESET_SET.has(value)) {
    return value as AdmissionDateRangePreset;
  }
  return "LAST_30_DAYS";
}

/**
 * Applications desk page window (JSON) — page / pageSize / search without RSC remount.
 * Authz + tenant isolation stay inside listApplications → requireAdmissionsUser.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { listApplications } = await import("@/server/services/admissions/applications");
    const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
    const { requireAdmissionsUser } = await import("@/server/authz/admissions");

    // Authz runs again inside listApplications (cached); used here for institution timezone.
    const ctx = await requireAdmissionsUser();
    const timeZone = await getInstitutionTimezone(ctx.session.user.institution_id).catch(
      () => null,
    );

    const datePreset = asPreset(body.datePreset);
    let submittedFrom =
      typeof body.submittedFrom === "string" ? body.submittedFrom.trim() : "";
    let submittedTo = typeof body.submittedTo === "string" ? body.submittedTo.trim() : "";

    if ((!submittedFrom || !submittedTo) && datePreset !== "ALL") {
      const range = resolveInstitutionDateRange({
        preset: datePreset,
        customFrom: typeof body.from === "string" ? body.from : null,
        customTo: typeof body.to === "string" ? body.to : null,
        timeZone,
      });
      if (range.fromIso && range.toIso) {
        submittedFrom = range.fromIso;
        submittedTo = range.toIso;
      }
    }

    const result = await listApplications({
      ...body,
      submittedFrom: datePreset === "ALL" ? undefined : submittedFrom || undefined,
      submittedTo: datePreset === "ALL" ? undefined : submittedTo || undefined,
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
      logger.error("Applications desk-page API failed");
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
        pageSize: 25,
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
