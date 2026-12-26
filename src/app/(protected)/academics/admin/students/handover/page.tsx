import { AcademicsAdmissionsHandoverWorkspace } from "@/components/academic/academics-admissions-handover-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listAcademicsAdmissionsHandovers,
  listActiveAwardingUniversitiesForAcademics,
} from "@/server/services/academic-mapping/admissions-handover";
import type { AcademicsHandoverWorkspaceStatus } from "@/types/academics-admission-handover";

export const dynamic = "force-dynamic";

function parseWorkspaceStatus(value: string | string[] | undefined): AcademicsHandoverWorkspaceStatus {
  const raw = Array.isArray(value) ? value[0] : value;
  if (
    raw === "AWAITING_SETUP" ||
    raw === "READY" ||
    raw === "ACTIVATED" ||
    raw === "EXCEPTIONS"
  ) {
    return raw;
  }
  return "READY";
}

export default async function AcademicsAdmissionsHandoverPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const query = parseListQuery({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
  });
  const workspaceStatus = parseWorkspaceStatus(params.status);
  const configured = isPublicSupabaseConfigured();
  let items: Awaited<ReturnType<typeof listAcademicsAdmissionsHandovers>>["items"] = [];
  let total = 0;
  let loadError: string | undefined;
  let awardingUniversityOptions: Awaited<
    ReturnType<typeof listActiveAwardingUniversitiesForAcademics>
  > = [];

  if (configured) {
    try {
      try {
        awardingUniversityOptions = await listActiveAwardingUniversitiesForAcademics();
      } catch {
        awardingUniversityOptions = [];
      }
      const list = await listAcademicsAdmissionsHandovers({
        workspaceStatus,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      });
      items = list.items;
      total = list.total;
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Fetch from Admissions could not be loaded.";
    }
  } else {
    loadError = "This page cannot be loaded right now. Try again later or contact your administrator.";
  }

  const deskAuth = await resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" });

  return (
    <AcademicsAdmissionsHandoverWorkspace
      items={items}
      total={total}
      page={query.page}
      pageSize={query.pageSize}
      search={query.search}
      workspaceStatus={workspaceStatus}
      loadError={loadError}
      awardingUniversityOptions={awardingUniversityOptions}
      deskAuthKey={deskAuth.authKey}
    />
  );
}
