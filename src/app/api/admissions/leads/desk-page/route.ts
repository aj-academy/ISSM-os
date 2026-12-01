import { NextResponse } from "next/server";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Lead Desk page window (JSON): Go / Next / Prev / search without RSC remount.
 * Authz + tenant isolation stay inside listLeads -> requireAdmissionsUser.
 */
export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  const startedAt = performance.now();
  const headers = () => ({
    ...NO_STORE_HEADERS,
    "X-Request-ID": requestId,
    "Server-Timing": `lead_page;dur=${(performance.now() - startedAt).toFixed(1)}`,
  });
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
      { status: 200, headers: headers() },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    const cause = isAppError(error) ? error.cause : null;
    const databaseCode =
      cause && typeof cause === "object" && "code" in cause &&
      typeof cause.code === "string" && /^[A-Z0-9]{5}$/.test(cause.code)
        ? cause.code
        : undefined;
    // No request body, search term, identity, credential, or upstream error text.
    logger.error("Lead Desk desk-page API failed", {
      requestId,
      deploymentSha: process.env.VERCEL_GIT_COMMIT_SHA ?? "local",
      route: "/api/admissions/leads/desk-page",
      queryCategory: "lead_page",
      durationMs: Math.round(performance.now() - startedAt),
      code: safe.code,
      databaseCode,
      timeout: databaseCode === "57014" ? "statement" : undefined,
    });
    return NextResponse.json(
      {
        ok: false as const,
        message: safe.code === "INTERNAL_ERROR"
          ? `${safe.message} Reference: ${requestId}`
          : safe.message,
        requestId,
        rows: [],
        total: 0,
        page: 1,
        pageSize: 50,
        nextCursor: null,
      },
      { status: safe.httpStatus, headers: headers() },
    );
  }
}
