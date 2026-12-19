import { PeopleWorkspace } from "@/components/people/people-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listStudents } from "@/server/services/student-management/students";

export const dynamic = "force-dynamic";

export default async function StudentsPage({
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
  let listWarning: string | undefined;

  if (configured) {
    const { resetCampusStudentCountRuntimeState } = await import(
      "@/server/services/people/campus-scoped-counts"
    );
    // Post-RLS QA: clear any stale process-local RPC miss backoff once per request path.
    resetCampusStudentCountRuntimeState();
  }

  const [listOutcome, deskAuth] = await Promise.all([
    configured
      ? // Cold RSC: rows only — exact count rides the soft-desk client path (includeCount: true).
        listStudents(query, { includeCount: false }).catch((error: unknown) => ({
          errorMessage: isAppError(error) ? error.safeMessage : "Students could not be loaded.",
        }))
      : Promise.resolve(null),
    resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" }),
  ]);

  if (listOutcome && "errorMessage" in listOutcome) {
    loadError = listOutcome.errorMessage;
  } else if (listOutcome) {
    rows = listOutcome.items as unknown as Record<string, string | number | null>[];
    total = listOutcome.total;
    if ("countIncomplete" in listOutcome && listOutcome.countIncomplete) {
      listWarning =
        ("countErrorMessage" in listOutcome &&
          typeof listOutcome.countErrorMessage === "string" &&
          listOutcome.countErrorMessage) ||
        "Exact student total loading…";
    }
  }

  return (
    <PeopleWorkspace
      kind="students"
      rows={rows}
      total={total}
      page={query.page}
      pageSize={query.pageSize}
      search={query.search}
      status={query.status}
      configured={configured}
      loadError={loadError}
      listWarning={listWarning}
      deskAuthKey={deskAuth.authKey}
    />
  );
}
