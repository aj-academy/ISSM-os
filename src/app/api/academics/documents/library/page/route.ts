import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseDocumentsListQuery } from "@/lib/academic/documents-list-query";
import { requireAcademicRole } from "@/server/authz/modules";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Soft JSON page for Academics document library (admin/coordinator/faculty/student).
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const roleRaw = String(body.role ?? "ACADEMIC_ADMIN").toUpperCase();
    const role =
      roleRaw === "FACULTY_COORDINATOR" || roleRaw === "COORDINATOR"
        ? ("FACULTY_COORDINATOR" as const)
        : roleRaw === "FACULTY"
          ? ("FACULTY" as const)
          : roleRaw === "STUDENT"
            ? ("STUDENT" as const)
            : ("ACADEMIC_ADMIN" as const);
    const session =
      role === "FACULTY"
        ? await requireAcademicRole(["FACULTY"])
        : role === "STUDENT"
          ? await requireAcademicRole(["STUDENT"])
          : role === "FACULTY_COORDINATOR"
            ? await requireAcademicRole(["FACULTY_COORDINATOR"])
            : await requireAcademicRole(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
    const listBasePath =
      typeof body.listBasePath === "string" && body.listBasePath.startsWith("/")
        ? body.listBasePath
        : "/academics/admin/documents";
    const query = parseDocumentsListQuery({
      page: body.page != null ? String(body.page) : undefined,
      pageSize: body.pageSize != null ? String(body.pageSize) : undefined,
      q: body.q != null ? String(body.q) : body.search != null ? String(body.search) : undefined,
      category: body.category != null ? String(body.category) : undefined,
      group: body.group != null ? String(body.group) : undefined,
      status: body.status != null ? String(body.status) : undefined,
      ownerType: body.ownerType != null ? String(body.ownerType) : undefined,
      owner: body.ownerKey != null ? String(body.ownerKey) : undefined,
      sort: body.sort != null ? String(body.sort) : undefined,
    });
    const { loadDocumentsListPage } = await import("@/server/services/academic-documents/workspace");
    const page = await loadDocumentsListPage(session, role, query, listBasePath);
    return NextResponse.json(
      {
        ok: true as const,
        rows: page.items,
        total: page.total,
        totalExact: true,
        page: page.page,
        pageSize: page.pageSize,
        message: page.message,
        persistence: page.persistence,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics documents library page API failed");
    }
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status: safe.httpStatus, headers: NO_STORE },
    );
  }
}
