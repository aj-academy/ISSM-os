import "server-only";

import { BoundedPageFetchError, collectBoundedPages } from "@/lib/admissions/bounded-page-fetch";
import { chunkIds } from "@/lib/admissions/application-search";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export const SELECTED_DECISION_STUB_SELECT =
  "id, application_id, decided_at, updated_at, created_at";
export const SELECTED_LIST_SCAN_BATCH = 250;

type SupabaseClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

export async function loadSelectedDecisionStubs(
  supabase: SupabaseClient,
  institutionId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  applyFilters: (request: any) => any,
  expectedTotal?: number | null,
  stubSelect: string = SELECTED_DECISION_STUB_SELECT,
): Promise<Record<string, unknown>[]> {
  try {
    return (await collectBoundedPages(
      async (rangeFrom, rangeTo) => {
        const { data, error } = await applyFilters(
          supabase
            .from("admission_selection_decisions")
            .select(stubSelect)
            .eq("institution_id", institutionId)
            .eq("decision", "SELECTED")
            .order("decided_at", { ascending: false })
            .order("id", { ascending: false }),
        ).range(rangeFrom, rangeTo);
        if (error) {
          return {
            rows: [],
            error: {
              code: error.code,
              message: error.message,
              details: error.details,
              hint: error.hint,
            },
          };
        }
        return { rows: (data ?? []) as Array<Record<string, unknown> & { id: string }> };
      },
      {
        pageSize: SELECTED_LIST_SCAN_BATCH,
        expectedTotal: expectedTotal ?? null,
      },
    )) as Record<string, unknown>[];
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Selected students decision stub collect failed", {
        message: error.message,
        code: error.causeError?.code ?? error.code,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    throw error;
  }
}

export async function hydrateSelectedApplications(
  supabase: SupabaseClient,
  institutionId: string,
  applicationListSelect: string,
  applicationIds: string[],
): Promise<Map<string, Record<string, unknown>>> {
  const map = new Map<string, Record<string, unknown>>();
  if (applicationIds.length === 0) return map;
  for (const chunk of chunkIds(applicationIds, 150)) {
    const { data, error } = await supabase
      .from("admission_applications")
      .select(applicationListSelect)
      .eq("institution_id", institutionId)
      .in("id", chunk);
    if (error) {
      logger.error("Selected students application hydrate failed", {
        code: error.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of data ?? []) {
      map.set(String((row as unknown as Record<string, unknown>).id), row as unknown as Record<string, unknown>);
    }
  }
  return map;
}

export async function headSelectedDecisionCount(
  supabase: SupabaseClient,
  institutionId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  applyFilters: (request: any) => any,
): Promise<number> {
  const { count, error } = await applyFilters(
    supabase
      .from("admission_selection_decisions")
      .select("id", { count: "estimated", head: true })
      .eq("institution_id", institutionId)
      .eq("decision", "SELECTED"),
  );
  if (error) {
    logger.error("Selected students estimated count failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return count ?? 0;
}