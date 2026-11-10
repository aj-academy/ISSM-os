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

async function listAllOperationalPlatformUsers(input: {
  status?: string;
  module?: string;
  role?: string;
}) {
  // Server helper clamps pageSize to 50; load pages sequentially for the client DataTable.
  const pageSize = 50;
  const maxPages = 20; // hard cap: 1,000 rows for the Users / Access client table
  const firstPage = await listOperationalPlatformUsers({
    page: 1,
    pageSize,
    status: input.status,
    module: input.module,
    role: input.role,
  });

  const items = [...firstPage.items];
  const totalPages = Math.min(firstPage.totalPages, maxPages);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await listOperationalPlatformUsers({
      page,
      pageSize,
      status: input.status,
      module: input.module,
      role: input.role,
    });
    items.push(...next.items);
    if (next.items.length === 0) break;
  }
  return items;
}

export default async function GlobalSuperAdminUsersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  let users: Awaited<ReturnType<typeof listAllOperationalPlatformUsers>> = [];
  let campuses: Awaited<ReturnType<typeof listActiveCampuses>> = [];
  let loadError: string | undefined;
  try {
    [users, campuses] = await Promise.all([
      listAllOperationalPlatformUsers({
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
    >
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading users…</p>}>
        <SuperAdminUsersWorkspace
          initialUsers={users}
          campuses={campuses}
          loadError={loadError}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
