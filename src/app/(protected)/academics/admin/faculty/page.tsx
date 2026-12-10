import { PeopleWorkspace } from "@/components/people/people-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listFaculty } from "@/server/services/faculty-management/faculty";

export const dynamic = "force-dynamic";

export default async function FacultyPage({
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
    status: params.status,
  });
  const configured = isPublicSupabaseConfigured();
  let rows: Record<string, string | number | null>[] = [];
  let total = 0;
  let loadError: string | undefined;

  const [listOutcome, deskAuth] = await Promise.all([
    configured
      ? listFaculty(query).catch((error: unknown) => ({
          errorMessage: isAppError(error) ? error.safeMessage : "Faculty could not be loaded.",
        }))
      : Promise.resolve(null),
    resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" }),
  ]);

  if (listOutcome && "errorMessage" in listOutcome) {
    loadError = listOutcome.errorMessage;
  } else if (listOutcome) {
    rows = listOutcome.items as unknown as Record<string, string | number | null>[];
    total = listOutcome.total;
  }

  return (
      <PeopleWorkspace
        kind="faculty"
        rows={rows}
        total={total}
        page={query.page}
        pageSize={query.pageSize}
        search={query.search}
        status={query.status}
        configured={configured}
        loadError={loadError}
        deskAuthKey={deskAuth.authKey}
      />
  );
}
