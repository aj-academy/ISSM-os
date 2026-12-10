import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { DuplicateInboxWorkspace } from "@/components/admissions/duplicate-inbox-workspace";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import {
  type AdmissionDateRangePreset,
  resolveDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listDuplicateInbox } from "@/server/services/admissions/lead-duplicate-inbox";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

async function DuplicatesStream({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const pageSizeRaw = Math.max(1, Number(first(params.pageSize) ?? "25") || 25);
  const pageSizeRequested = [10, 20, 25, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 25;
  const fromParam = (first(params.from) ?? "").trim();
  const toParam = (first(params.to) ?? "").trim();
  const presetRaw = (first(params.preset) ?? "").trim();
  const preset = (
    presetRaw ||
    (fromParam || toParam ? "CUSTOM" : "LAST_30_DAYS")
  ) as AdmissionDateRangePreset;
  const resolvedRange = resolveDateRangePreset(
    preset,
    fromParam || null,
    toParam || null,
    new Date(),
    null,
  );
  const filters = {
    search: (first(params.search) ?? "").trim(),
    status: (first(params.status) ?? "ALL").trim() || "ALL",
    duplicateType: (first(params.duplicateType) ?? "ALL").trim() || "ALL",
    from: fromParam,
    to: toParam,
    preset,
  };

  let loadError: string | undefined;
  let rows: Awaited<ReturnType<typeof listDuplicateInbox>>["rows"] = [];
  let total = 0;
  let pageSize = pageSizeRequested;

  // First paint: list only. KPI badges load via /api/.../queue-counts (no 6× COUNT on SSR).
  // GSA / Admissions Admin see all rows; other admissions lead staff see only self-recorded.
  if (configured) {
    try {
      if (!ctx.canManageLeads) {
        loadError = "Duplicate Inbox is available to Admissions staff with lead access.";
      } else {
        const listed = await listDuplicateInbox({
          page,
          pageSize: pageSizeRequested,
          search: filters.search || undefined,
          status: filters.status,
          duplicateType: filters.duplicateType,
          from: resolvedRange.from ?? undefined,
          to: resolvedRange.to ?? undefined,
        });
        rows = listed.rows;
        total = listed.total;
        pageSize = listed.pageSize;
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Duplicate Inbox could not be loaded.";
    }
  }

  const canResolveDuplicates = ctx.canManageLeadOps || ctx.canManageLeadSources;

  return (
    <DuplicateInboxWorkspace
      rows={rows}
      total={total}
      page={page}
      pageSize={pageSize}
      filters={filters}
      queueCounts={{
        TOTAL: 0,
        NEW_TODAY: 0,
        VENDOR: 0,
        IMPORT: 0,
        INTEGRATION: 0,
        NEEDS_REVIEW: 0,
      }}
      queueCountsUnavailable
      bootstrapQueueCounts
      canResolveDuplicates={canResolveDuplicates}
      loadError={loadError}
      configured={configured}
    />
  );
}

export default async function AdmissionsDuplicatesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <>
      <ShellPageChrome pageTitle="Duplicates" />
      <Suspense fallback={<AdmissionsRoutePending label="Opening duplicates…" />}>
        <DuplicatesStream searchParams={searchParams} />
      </Suspense>
    </>
  );
}
