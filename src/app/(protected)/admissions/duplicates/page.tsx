import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { DuplicateInboxWorkspace } from "@/components/admissions/duplicate-inbox-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  countDuplicateInboxQueues,
  listDuplicateInbox,
} from "@/server/services/admissions/lead-duplicate-inbox";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsDuplicatesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const filters = {
    search: (first(params.search) ?? "").trim(),
    status: (first(params.status) ?? "ALL").trim() || "ALL",
    duplicateType: (first(params.duplicateType) ?? "ALL").trim() || "ALL",
    from: (first(params.from) ?? "").trim(),
    to: (first(params.to) ?? "").trim(),
  };

  let loadError: string | undefined;
  let rows: Awaited<ReturnType<typeof listDuplicateInbox>>["rows"] = [];
  let total = 0;
  let pageSize = 25;
  let queueCounts = {
    TOTAL: 0,
    NEW_TODAY: 0,
    VENDOR: 0,
    IMPORT: 0,
    INTEGRATION: 0,
    NEEDS_REVIEW: 0,
  };

  if (configured) {
    try {
      if (!ctx.canManageLeadOps && !ctx.canManageLeadSources) {
        loadError = "Duplicate Inbox is available to Admissions ops managers and source managers.";
      } else {
        const [listed, counts] = await Promise.all([
          listDuplicateInbox({
            page,
            pageSize: 25,
            search: filters.search || undefined,
            status: filters.status,
            duplicateType: filters.duplicateType,
            from: filters.from ? new Date(`${filters.from}T00:00:00.000Z`).toISOString() : undefined,
            to: filters.to ? new Date(`${filters.to}T23:59:59.999Z`).toISOString() : undefined,
          }),
          countDuplicateInboxQueues().catch(() => queueCounts),
        ]);
        rows = listed.rows;
        total = listed.total;
        pageSize = listed.pageSize;
        queueCounts = counts;
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Duplicate Inbox could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Duplicates" />
      <DuplicateInboxWorkspace
        rows={rows}
        total={total}
        page={page}
        pageSize={pageSize}
        filters={filters}
        queueCounts={queueCounts}
        loadError={loadError}
        configured={configured}
      />
    </>
  );
}
