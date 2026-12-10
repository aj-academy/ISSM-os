import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseListQuery } from "@/lib/pagination";
import { requireActiveUser } from "@/server/authz/require-user";
import { ACADEMIC_TABS, type AcademicTab } from "@/types/academic-masters";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

function isAcademicTab(value: string): value is AcademicTab {
  return (ACADEMIC_TABS as readonly string[]).includes(value);
}

/**
 * Academics Setup masters page (JSON) — pagination/search without remounting the admin shell.
 * Display options are tab-scoped and run in parallel with the list query.
 */
export async function POST(request: Request) {
  const receivedAt = Date.now();
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parseMs = Date.now() - receivedAt;
    const rawTab = String(body.tab ?? "programmes");
    const tab: AcademicTab =
      rawTab === "batches"
        ? "academic-years"
        : isAcademicTab(rawTab)
          ? rawTab
          : "programmes";
    const query = parseListQuery({
      page: body.page,
      pageSize: body.pageSize,
      search: body.search,
      status: body.status,
    });
    const debugTiming = body.debugTiming === true;
    const includeDisplayOptions = body.includeDisplayOptions !== false;
    // Resolve canonical session once per Route Handler request (shared between options + list).
    const session = await requireActiveUser();

    const timings: Record<string, number> = {
      routeParseMs: parseMs,
      optionsMs: 0,
      listMs: 0,
      parallelMs: 0,
    };

    type OptionsPayload = Awaited<
      ReturnType<typeof import("@/server/services/academic-masters/list").listSetupDisplayOptions>
    >;

    const optionsPromise = includeDisplayOptions
      ? (async () => {
          const t0 = Date.now();
          const { listSetupDisplayOptions } = await import(
            "@/server/services/academic-masters/list"
          );
          const options = await listSetupDisplayOptions(tab, { session });
          timings.optionsMs = Date.now() - t0;
          return options;
        })()
      : Promise.resolve(null as OptionsPayload | null);

    const parallelStarted = Date.now();
    if (tab === "sections") {
      const { listCampusSections } = await import(
        "@/server/services/academic-mapping/campus-setup"
      );
      const listPromise = (async () => {
        const t0 = Date.now();
        const list = await listCampusSections(query, {
          debugTiming,
          expectedCampusId: body.expectedCampusId,
          session,
        });
        timings.listMs = Date.now() - t0;
        return list;
      })();
      const [options, list] = await Promise.all([optionsPromise, listPromise]);
      timings.parallelMs = Date.now() - parallelStarted;
      return NextResponse.json(
        {
          ok: true as const,
          tab,
          rows: list.items,
          total: list.total,
          teachers: list.teachers,
          options,
          page: query.page,
          pageSize: query.pageSize,
          search: query.search,
          status: query.status,
          ...(debugTiming
            ? {
                timings: {
                  ...timings,
                  ...(list.timings ?? {}),
                  routeTotalMs: Date.now() - receivedAt,
                },
              }
            : {}),
        },
        { status: 200, headers: NO_STORE },
      );
    }

    const { listAcademicMasters } = await import("@/server/services/academic-masters/list");
    const listPromise = (async () => {
      const t0 = Date.now();
      const list = await listAcademicMasters(tab, query, {
        expectedCampusId: body.expectedCampusId,
        session,
      });
      timings.listMs = Date.now() - t0;
      return list;
    })();
    const [options, list] = await Promise.all([optionsPromise, listPromise]);
    timings.parallelMs = Date.now() - parallelStarted;
    return NextResponse.json(
      {
        ok: true as const,
        tab,
        rows: list.items,
        total: list.total,
        teachers: {},
        options,
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: query.status,
        ...(debugTiming
          ? { timings: { ...timings, routeTotalMs: Date.now() - receivedAt } }
          : {}),
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics setup page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      {
        ok: false as const,
        message: safe.message,
        rows: [],
        total: 0,
        teachers: {},
        options: null,
        page: 1,
        pageSize: 25,
        routeTotalMs: Date.now() - receivedAt,
      },
      { status, headers: NO_STORE },
    );
  }
}
