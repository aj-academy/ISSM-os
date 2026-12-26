import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsDeletionRequestsWorkspace } from "@/components/admissions/deletion-requests-workspace";
import {
  parseDeletedLeadDateGroupList,
  parseDeletionRequestList,
} from "@/lib/data-protection/deletion-requests";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsDeletionRequestsRoute } from "@/server/authz/admissions";
import { loadStaffAdmissionsDeletionRequestsWorkspace } from "@/server/services/data-protection/deletion-requests";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const EMPTY_GROUPS = parseDeletedLeadDateGroupList({
  code: "OK",
  timezone: null,
  total: 0,
  limit: 30,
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
  const ctx = await guardAdmissionsDeletionRequestsRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const groupsPage = Math.max(1, Number(first(params.gpage) ?? "1") || 1);
  const requestsPage = Math.max(1, Number(first(params.rpage) ?? "1") || 1);
  const groupsPageSize = 30;
  const requestsPageSize = 25;
  const search = first(params.q)?.trim() || undefined;

  let dateGroups = EMPTY_GROUPS;
  let myRequests = EMPTY_REQUESTS;
  let flatLeads = null as Awaited<
    ReturnType<typeof loadStaffAdmissionsDeletionRequestsWorkspace>
  >["flatLeads"];
  let loadError: string | undefined;

  if (!configured) {
    loadError = "This page cannot be loaded right now. Try again later or contact your administrator.";
  } else if (!ctx.canAccessDeletionRequests) {
    loadError = "Deletion requests are available to Super Admin only.";
  } else {
    try {
      const loaded = await loadStaffAdmissionsDeletionRequestsWorkspace({
        search,
        groupsLimit: groupsPageSize,
        groupsOffset: (groupsPage - 1) * groupsPageSize,
        requestsLimit: requestsPageSize,
        requestsOffset: (requestsPage - 1) * requestsPageSize,
      });
      dateGroups = loaded.dateGroups;
      myRequests = loaded.myRequests;
      flatLeads = loaded.flatLeads;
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
      />
      <AdmissionsDeletionRequestsWorkspace
        dateGroups={dateGroups}
        flatLeads={flatLeads}
        myRequests={myRequests}
        loadError={loadError}
        groupsPage={groupsPage}
        groupsPageSize={groupsPageSize}
        requestsPage={requestsPage}
        requestsPageSize={requestsPageSize}
      />
    </>
  );
}
