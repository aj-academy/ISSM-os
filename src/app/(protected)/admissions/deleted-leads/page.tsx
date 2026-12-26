import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { DeletedLeadsMonitorWorkspace } from "@/components/admissions/deleted-leads-monitor-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsDeletedLeadsMonitorRoute } from "@/server/authz/admissions";
import { listAdmissionsDeletedLeadsMonitor } from "@/server/services/admissions/deleted-leads-monitor";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsDeletedLeadsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await guardAdmissionsDeletedLeadsMonitorRoute();
  const params = await searchParams;
  const search = first(params.q)?.trim() || undefined;
  const recoveryStatus =
    (first(params.status) as "ALL" | "DELETED" | "RESTORED" | undefined) ?? "ALL";
  const bulkOperationId = first(params.bulk)?.trim() || undefined;
  const deletedBy = first(params.deletedBy)?.trim() || undefined;
  const assignedTo = first(params.assignedTo)?.trim() || undefined;
  const source = first(params.source)?.trim() || undefined;
  const reason = first(params.reason)?.trim() || undefined;
  const deletedFrom = first(params.from)?.trim() || undefined;
  const deletedTo = first(params.to)?.trim() || undefined;

  let items: Awaited<ReturnType<typeof listAdmissionsDeletedLeadsMonitor>>["items"] = [];
  let hasMore = false;
  let deletedToday = 0;
  let deletedThisMonth = 0;
  let currentlyDeletedLeads = 0;
  let restoredEventsThisMonth = 0;
  let loadError: string | undefined;

  if (!isPublicSupabaseConfigured()) {
    loadError = "This page cannot be loaded right now. Try again later or contact your administrator.";
  } else {
    try {
      const loaded = await listAdmissionsDeletedLeadsMonitor({
        search,
        recoveryStatus,
        bulkOperationId,
        deletedBy,
        assignedTo,
        source,
        reason,
        deletedFrom,
        deletedTo,
        limit: 25,
      });
      items = loaded.items;
      hasMore = loaded.hasMore;
      deletedToday = loaded.deletedToday;
      deletedThisMonth = loaded.deletedThisMonth;
      currentlyDeletedLeads = loaded.currentlyDeletedLeads;
      restoredEventsThisMonth = loaded.restoredEventsThisMonth;
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Deleted leads could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Deleted Leads" />
      <DeletedLeadsMonitorWorkspace
        initialItems={items}
        initialHasMore={hasMore}
        deletedToday={deletedToday}
        deletedThisMonth={deletedThisMonth}
        currentlyDeletedLeads={currentlyDeletedLeads}
        restoredEventsThisMonth={restoredEventsThisMonth}
        loadError={loadError}
        bulkOperationId={bulkOperationId ?? null}
        initialDeletedBy={deletedBy ?? null}
        initialAssignedTo={assignedTo ?? null}
        initialSource={source ?? null}
        initialReason={reason ?? null}
        initialDeletedFrom={deletedFrom ?? null}
        initialDeletedTo={deletedTo ?? null}
      />
    </>
  );
}