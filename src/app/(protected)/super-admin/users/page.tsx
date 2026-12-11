import { Suspense } from "react";
import { IssmLoader } from "@/components/ux/issm-loader";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminModuleAdminsWorkspace } from "@/components/super-admin/module-admins-workspace";
import { SuperAdminUsersWorkspace } from "@/components/super-admin/users-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { parseUserDirectoryCategory } from "@/lib/super-admin/user-categories";
import { parseUsersDirectoryQuery } from "@/lib/super-admin/users-directory-page";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listActiveCampuses } from "@/server/services/campuses/access";
import {
  listModuleAdmins,
  listOperationalPlatformUsers,
  listPlatformUsers,
} from "@/server/services/global-admin/platform-access";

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
  const category = parseUserDirectoryCategory(first(params.category));

  if (category === "module-admins") {
    let admins: Awaited<ReturnType<typeof listModuleAdmins>> = [];
    let users: Awaited<ReturnType<typeof listPlatformUsers>> = [];
    let campuses: Awaited<ReturnType<typeof listActiveCampuses>> = [];
    let loadError: string | undefined;
    try {
      [admins, users, campuses] = await Promise.all([
        listModuleAdmins(),
        listPlatformUsers(500),
        listActiveCampuses(),
      ]);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Module admins could not be loaded.";
    }

    return (
      <GlobalSuperAdminPageShell
        session={session}
        title="Module Admins"
        sidebarCurrent="users"
      >
        <Suspense fallback={<IssmLoader variant="section" label="Loading module admins…" />}>
          <SuperAdminModuleAdminsWorkspace
            admins={admins}
            users={users}
            campuses={campuses}
            loadError={loadError}
          />
        </Suspense>
      </GlobalSuperAdminPageShell>
    );
  }

  const query = parseUsersDirectoryQuery({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.q),
    sortKey: first(params.sortKey),
    sortDirection: first(params.sortDirection),
    status: first(params.status),
    module: first(params.module),
    role: first(params.role),
    campus: first(params.campus),
  });

  let usersPage: Awaited<ReturnType<typeof listOperationalPlatformUsers>> = {
    items: [],
    page: query.page,
    pageSize: query.pageSize,
    total: 0,
    totalPages: 1,
  };
  let campuses: Awaited<ReturnType<typeof listActiveCampuses>> = [];
  let loadError: string | undefined;
  try {
    [usersPage, campuses] = await Promise.all([
      listOperationalPlatformUsers({
        page: query.page,
        pageSize: query.pageSize,
        q: query.search,
        status: query.status,
        module: query.module,
        role: query.role,
        campusFilter: query.campus !== "ALL" ? query.campus : undefined,
        ignoreSidebarCampus: true,
        sortKey: query.sort?.key,
        sortDirection: query.sort?.direction,
      }),
      listActiveCampuses(),
    ]);
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Users could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Users"
      sidebarCurrent="users"
    >
      <Suspense fallback={<IssmLoader variant="section" label="Loading users…" />}>
        <SuperAdminUsersWorkspace
          users={usersPage.items}
          total={usersPage.total}
          page={usersPage.page}
          pageSize={usersPage.pageSize}
          search={query.search}
          sort={query.sort}
          campuses={campuses}
          loadError={loadError}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
