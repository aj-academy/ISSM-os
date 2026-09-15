import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { PeopleWorkspace } from "@/components/people/people-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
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

  if (configured) {
    try {
      const list = await listFaculty(query);
      rows = list.items as unknown as Record<string, string | number | null>[];
      total = list.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Faculty could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Faculty"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="faculty" />}
    >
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
      />
    </DashboardShell>
  );
}
