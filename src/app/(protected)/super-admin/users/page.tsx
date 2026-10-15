import { Suspense } from "react";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminUsersWorkspace } from "@/components/super-admin/users-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listOperationalPlatformUsers } from "@/server/services/global-admin/platform-access";
import { listActiveCampuses } from "@/server/services/campuses/access";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function GlobalSuperAdminUsersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  let directory: Awaited<ReturnType<typeof listOperationalPlatformUsers>> = {
    items: [],
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  };
  let campuses: Awaited<ReturnType<typeof listActiveCampuses>> = [];
  let loadError: string | undefined;
  try {
    [directory, campuses] = await Promise.all([
      listOperationalPlatformUsers({
        page,
        q: first(params.q),
        status: first(params.status),
        module: first(params.module),
        role: first(params.role),
      }),
      listActiveCampuses(),
    ]);
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Users could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Users / Access"
      sidebarCurrent="users"
      description="People on the selected campus, with roles, module access, and Module Admin status."
    >
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading users…</p>}>
        <SuperAdminUsersWorkspace
          initialUsers={directory.items}
          page={directory.page}
          pageCount={directory.totalPages}
          total={directory.total}
          campuses={campuses}
          loadError={loadError}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
