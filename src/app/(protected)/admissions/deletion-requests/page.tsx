import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsDeletionRequestsWorkspace } from "@/components/admissions/deletion-requests-workspace";
import {
  parseDeletionRequestList,
  parseStaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  listDeletionRequestsForDataProtection,
  listStaffDeletedLeadsForDeletionRequest,
} from "@/server/services/data-protection/deletion-requests";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const EMPTY_LEADS = parseStaffDeletedLeadList({
  code: "OK",
  total: 0,
  limit: 25,
  offset: 0,
  items: [],
  institutionId: null,
});

const EMPTY_REQUESTS = parseDeletionRequestList({
  code: "OK",
  summary: { pending: 0, approved: 0, rejected: 0, cancelled: 0, total: 0 },
  total: 0,
  limit: 25,
  offset: 0,
  items: [],
  institutions: [],
  requesters: [],
  viewerIsGlobalSuperAdmin: false,
});

export default async function AdmissionsDeletionRequestsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const requestsPage = Math.max(1, Number(first(params.rpage) ?? "1") || 1);
  const pageSize = 25;
  const requestsPageSize = 25;
  const search = first(params.q)?.trim() || undefined;

  let deletedLeads = EMPTY_LEADS;
  let myRequests = EMPTY_REQUESTS;
  let loadError: string | undefined;

  if (!configured) {
    loadError = "Database is not configured.";
  } else if (!ctx.canManageLeads) {
    loadError = "Deletion review requests are available to Admissions leads writers only.";
  } else {
    try {
      const [leads, requests] = await Promise.all([
        listStaffDeletedLeadsForDeletionRequest({
          search,
          limit: pageSize,
          offset: (page - 1) * pageSize,
        }),
        listDeletionRequestsForDataProtection(
          {
            search,
            limit: requestsPageSize,
            offset: (requestsPage - 1) * requestsPageSize,
            sort: "requested_desc",
          },
          "staff",
        ),
      ]);
      deletedLeads = leads;
      myRequests = requests;
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Deletion requests could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome
        pageTitle="Deletion Requests"
        pageSubtitle="Request Global Super Admin review for soft-deleted Admissions leads. Permanent deletion is not available."
      />
      <AdmissionsDeletionRequestsWorkspace
        deletedLeads={deletedLeads}
        myRequests={myRequests}
        loadError={loadError}
        page={page}
        pageSize={pageSize}
        requestsPage={requestsPage}
        requestsPageSize={requestsPageSize}
      />
    </>
  );
}
