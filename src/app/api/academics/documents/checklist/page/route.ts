import { NextResponse } from "next/server";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseComplianceChecklistQuery } from "@/lib/academic/document-compliance-query";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Soft JSON page for student document compliance checklist.
 */
export async function POST(request: Request) {
  const receivedAt = Date.now();
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const query = parseComplianceChecklistQuery({
      page: body.page != null ? String(body.page) : undefined,
      pageSize: body.pageSize != null ? String(body.pageSize) : undefined,
      q: body.q != null ? String(body.q) : body.search != null ? String(body.search) : undefined,
      checklistStatus: body.checklistStatus != null ? String(body.checklistStatus) : undefined,
      level: body.level != null ? String(body.level) : undefined,
      tab: body.tab != null ? String(body.tab) : "checklist",
    });

    const supabase = await createAuthenticatedServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      throw new AppError("UNAUTHENTICATED", "Sign in to view your compliance checklist.");
    }

    const { listStudentComplianceChecklist } = await import(
      "@/server/services/academic-document-compliance/submissions"
    );
    const list = await listStudentComplianceChecklist("STUDENT", user.id, query);
    return NextResponse.json(
      {
        ok: true as const,
        rows: list.items,
        total: list.total,
        query,
        persistence: list.persistence,
        message: list.message,
        routeTotalMs: Date.now() - receivedAt,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics documents checklist page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message, routeTotalMs: Date.now() - receivedAt },
      { status, headers: NO_STORE },
    );
  }
}