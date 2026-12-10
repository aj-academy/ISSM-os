import { NextResponse } from "next/server";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicRole } from "@/server/authz/modules";
import { listImportJobs } from "@/server/services/imports/jobs";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, private" };

/** Soft JSON endpoint for Academics import history table pagination. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const session = await requireAcademicRole(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
    assertCanManagePeople(session.roles);

    const typeRaw = String(body.type ?? "").toUpperCase();
    if (typeRaw !== "STUDENT" && typeRaw !== "FACULTY") {
      throw new AppError("VALIDATION_ERROR", "Invalid import type.");
    }
    const page = Math.max(1, Number(body.page ?? 1) || 1);
    const pageSize = Math.min(50, Math.max(5, Number(body.pageSize ?? 20) || 20));

    const history = await listImportJobs(typeRaw, { page, pageSize });
    return NextResponse.json(
      {
        ok: true as const,
        rows: history.items,
        total: history.total,
        totalExact: true,
        page: history.page,
        pageSize: history.pageSize,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error("academics.admin.imports.history.page failed");
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status: safe.httpStatus, headers: NO_STORE },
    );
  }
}
