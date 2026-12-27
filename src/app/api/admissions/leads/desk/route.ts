import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { isUuid } from "@/lib/ids/uuid";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { loadLeadWorkspaceDeskData } from "@/server/services/admissions/lead-workspace-desk";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Lead workspace drawer JSON — open/close without RSC remount of Lead Desk.
 * Fast path skips application lifecycle fan-out (`includeLifecycle=1` opt-in).
 */
export async function GET(request: Request) {
  try {
    const ctx = await requireAdmissionsUser();
    const url = new URL(request.url);
    const leadId = (url.searchParams.get("leadId") ?? "").trim();
    if (!leadId) {
      return NextResponse.json(
        { ok: false as const, message: "leadId is required.", data: null },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    if (!isUuid(leadId)) {
      return NextResponse.json(
        { ok: false as const, message: "Select a valid lead.", data: null },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    const includeLifecycle = url.searchParams.get("includeLifecycle") === "1";
    const data = await loadLeadWorkspaceDeskData(leadId, {
      canManageLeadOps: ctx.canManageLeadOps,
      includeApplicationLifecycle: includeLifecycle,
    });
    if (!data) {
      return NextResponse.json(
        { ok: false as const, message: "Lead Desk could not be loaded.", data: null },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }
    return NextResponse.json(
      { ok: true as const, data },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Lead Desk desk API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED"
        ? 401
        : safe.code === "FORBIDDEN"
          ? 403
          : safe.code === "VALIDATION_ERROR"
            ? 400
            : 500;
    return NextResponse.json(
      { ok: false as const, message: safe.message, data: null },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
