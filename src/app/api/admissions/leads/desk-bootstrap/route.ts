import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Lead Desk meta bootstrap (JSON) — exact total + queue KPIs + catalogues.
 * Prefer pairing with a fast `desk-page` (skipCount) so rows paint before this finishes.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const createMode = body.createMode === true || body.createMode === "true";
    const skipCatalogues =
      body.skipCatalogues === true || body.skipCatalogues === "true";
    const skipList = body.skipList === true || body.skipList === "true";
    const countsOnly = body.countsOnly === true || body.countsOnly === "true";
    const skipCounts = countsOnly || body.skipCounts === true || body.skipCounts === "true";

    const {
      listLeads,
      countLeadQueues,
      listAssignableLeadStaff,
      listLeadDeskImportBatchOptions,
      listLeadDeskSourceFilterOptions,
    } = await import("@/server/services/admissions/leads");
    const { listLeadSources } = await import(
      "@/server/services/admissions/lead-sources"
    );
    const { listOpenOfferingsForApplications } = await import(
      "@/server/services/admissions/applications"
    );
    const { getInstitutionTimezone } = await import(
      "@/server/services/timetable/timezone"
    );
    const { requireAdmissionsUser } = await import("@/server/authz/admissions");

    const ctx = await requireAdmissionsUser();
    const {
      createMode: _createMode,
      skipCatalogues: _skipCatalogues,
      skipList: _skipList,
      countsOnly: _countsOnly,
      skipCounts: _skipCounts,
      ...listFields
    } = body;

    if (countsOnly) {
      try {
        const queueCounts = await countLeadQueues(null, { ctx, filters: listFields });
        return NextResponse.json(
          {
            ok: true,
            rows: [],
            total: 0,
            totalExact: false,
            page: 1,
            pageSize: 50,
            nextCursor: null,
            queueCounts,
            queueCountsUnavailable: false,
            catalogues: null,
          },
          { headers: NO_STORE_HEADERS },
        );
      } catch (countsError) {
        const safe = toSafeClientError(countsError);
        if (safe.code === "UNAUTHENTICATED" || safe.code === "FORBIDDEN") {
          throw countsError;
        }
        logger.warn("Lead Desk countsOnly KPI refresh degraded", { code: safe.code });
        return NextResponse.json(
          {
            ok: true,
            rows: [],
            total: 0,
            totalExact: false,
            page: 1,
            pageSize: 50,
            nextCursor: null,
            queueCounts: null,
            queueCountsUnavailable: true,
            catalogues: null,
          },
          { headers: NO_STORE_HEADERS },
        );
      }
    }
    const institutionId = ctx.session.user.institution_id;
    const supabase = await createAuthenticatedServerClient();

    // Full list window (optional) vs tiny COUNT window when rows already came from desk-page.
    const listInput = skipList
      ? {
          ...listFields,
          page: 1,
          pageSize: 10,
          skipAttribution: true,
          skipCount: false,
        }
      : {
          ...listFields,
          skipAttribution: true,
          skipCount: false,
        };

    const [
      listOutcome,
      countsOutcome,
      staffOutcome,
      programmesOutcome,
      sourcesOutcome,
      filterSourcesOutcome,
      tzOutcome,
      offeringsOutcome,
    ] = await Promise.allSettled([
      listLeads(listInput, undefined, { countOnly: skipList }),
      skipCounts
        ? Promise.resolve(null)
        : countLeadQueues(null, { ctx, filters: listFields }),
      skipCatalogues
        ? Promise.resolve([])
        : listAssignableLeadStaff({ includeWorkloadCounts: false }),
      skipCatalogues
        ? Promise.resolve({ data: [], error: null })
        : supabase
            .from("programmes")
            .select("id, code, name")
            .eq("institution_id", institutionId)
            .eq("status", "ACTIVE")
            .order("code"),
      skipCatalogues ? Promise.resolve([]) : listLeadSources({ activeOnly: true }),
      skipCatalogues ? Promise.resolve([]) : listLeadDeskSourceFilterOptions({ ctx }),
      skipCatalogues
        ? Promise.resolve(null)
        : getInstitutionTimezone(institutionId).catch(() => null),
      createMode && !skipCatalogues
        ? listOpenOfferingsForApplications()
        : Promise.resolve([]),
    ]);

    const timeZone = tzOutcome.status === "fulfilled" ? tzOutcome.value : null;
    const importBatches = skipCatalogues
      ? []
      : await listLeadDeskImportBatchOptions({ ctx, timeZone }).catch(() => []);

    const listOk = listOutcome.status === "fulfilled";
    const list = listOk
      ? listOutcome.value
      : {
          rows: [],
          total: 0,
          page: 1,
          pageSize: 50,
          totalExact: false,
        };

    const queueCounts =
      countsOutcome.status === "fulfilled"
        ? countsOutcome.value
        : {
            ALL: 0,
            MY: 0,
            UNASSIGNED: 0,
            ASSIGNED: 0,
            NEEDS_FOLLOW_UP: 0,
            OVERDUE: 0,
            QUALIFIED: 0,
            CONVERTED: 0,
          };

    const staffOptions =
      staffOutcome.status === "fulfilled"
        ? staffOutcome.value.map((row) => ({
            id: row.id,
            full_name: row.full_name,
            email: row.email,
            role_code: row.role_code,
          }))
        : [];

    const programmes =
      programmesOutcome.status === "fulfilled" &&
      programmesOutcome.value &&
      !("error" in programmesOutcome.value && programmesOutcome.value.error)
        ? ((programmesOutcome.value as {
            data?: Array<{ id: string; code: string; name: string }>;
          }).data ?? [])
        : [];

    const activeSources =
      sourcesOutcome.status === "fulfilled" ? sourcesOutcome.value : [];

    const filterSources =
      filterSourcesOutcome.status === "fulfilled" && filterSourcesOutcome.value.length > 0
        ? filterSourcesOutcome.value
        : activeSources;

    const openOfferings =
      offeringsOutcome.status === "fulfilled"
        ? offeringsOutcome.value.map((o) => ({ id: o.id, label: o.label }))
        : [];

    const last = list.rows[list.rows.length - 1];
    // Meta-only mode succeeds when KPIs/catalogues path ran; list is only for exact total.
    const ok = skipList ? true : listOk;

    return NextResponse.json(
      {
        ok,
        message:
          !listOk && !skipList
            ? listOutcome.status === "rejected"
              ? toSafeClientError(listOutcome.reason).message
              : "Lead list failed."
            : undefined,
        rows: skipList ? [] : list.rows,
        total: list.total,
        totalExact: Boolean(list.totalExact),
        page: list.page,
        pageSize: list.pageSize,
        nextCursor:
          !skipList && last?.created_at && last?.id
            ? { createdAt: last.created_at, id: last.id }
            : null,
        queueCounts,
        queueCountsUnavailable: countsOutcome.status !== "fulfilled",
        catalogues: {
          staffOptions,
          programmes,
          activeSources,
          filterSources,
          importBatches,
          openOfferings,
          timeZone,
        },
      },
      { status: ok ? 200 : 500, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Lead Desk desk-bootstrap API failed");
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
        totalExact: false,
        page: 1,
        pageSize: 50,
        nextCursor: null,
        queueCounts: null,
        queueCountsUnavailable: true,
        catalogues: null,
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
