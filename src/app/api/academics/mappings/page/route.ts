import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseListQuery } from "@/lib/pagination";
import {
  TEACHING_ASSIGNMENT_TYPES,
  type TeachingAssignmentTypeFilter,
} from "@/lib/teaching-assignments";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

function parseAssignmentType(raw: unknown): TeachingAssignmentTypeFilter {
  const value = typeof raw === "string" ? raw.toUpperCase() : "ALL";
  return (TEACHING_ASSIGNMENT_TYPES as readonly string[]).includes(value)
    ? (value as TeachingAssignmentTypeFilter)
    : "ALL";
}

function parseStatus(raw: unknown): "ACTIVE" | "ENDED" | "ALL" {
  const value = typeof raw === "string" ? raw.toUpperCase() : "ACTIVE";
  if (value === "ENDED" || value === "ALL" || value === "ACTIVE") return value;
  return "ACTIVE";
}

/**
 * Teaching assignments page (JSON) — soft pagination without RSC remount.
 * Authz stays inside listTeachingAssignments (requireReader / RLS).
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const base = parseListQuery({
      page: body.page,
      pageSize: body.pageSize,
      search: body.search,
      status: body.status,
    });
    const includeOptions = body.includeOptions === true;
    const { listTeachingAssignments } = await import(
      "@/server/services/academic-mapping/assignments"
    );
    const listPromise = listTeachingAssignments(
      {
        page: base.page,
        pageSize: base.pageSize,
        search: base.search,
        status: parseStatus(body.status ?? base.status),
        assignmentType: parseAssignmentType(body.assignmentType),
        programmeId: typeof body.programmeId === "string" ? body.programmeId : undefined,
        batchId: typeof body.batchId === "string" ? body.batchId : undefined,
        semesterId: typeof body.semesterId === "string" ? body.semesterId : undefined,
        sectionId: typeof body.sectionId === "string" ? body.sectionId : undefined,
        subjectId: typeof body.subjectId === "string" ? body.subjectId : undefined,
        facultyProfileId:
          typeof body.facultyProfileId === "string" ? body.facultyProfileId : undefined,
        academicYearId: typeof body.academicYearId === "string" ? body.academicYearId : undefined,
      },
      { expectedCampusId: body.expectedCampusId },
    );
    const optionsPromise = includeOptions
      ? import("@/server/services/academic-mapping/options")
          .then((mod) => mod.listAcademicSelectOptions())
          .catch((optionsError) => {
            logger.warn("academics.mappings.page options failed", {
              code: toSafeClientError(optionsError).code,
            });
            return null;
          })
      : Promise.resolve(null);
    const [list, options] = await Promise.all([listPromise, optionsPromise]);
    return NextResponse.json(
      {
        ok: true as const,
        rows: list.items,
        total: list.total,
        totalExact: true,
        page: base.page,
        pageSize: base.pageSize,
        ...(includeOptions && options ? { options } : {}),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    logger.warn("academics.mappings.page failed", { code: safe.code });
    const status =
      safe.code === "UNAUTHENTICATED"
        ? 401
        : safe.code === "FORBIDDEN"
          ? 403
          : safe.httpStatus;
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status, headers: NO_STORE },
    );
  }
}
