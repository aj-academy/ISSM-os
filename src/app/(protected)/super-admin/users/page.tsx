import { Suspense } from "react";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminUsersWorkspace } from "@/components/super-admin/users-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { parseUserDirectoryCategory } from "@/lib/super-admin/user-categories";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  countOperationalUsersByCategory,
  listModuleAdmins,
  listOperationalPlatformUsers,
  listPlatformUsers,
  type UserDirectoryCategoryCount,
} from "@/server/services/global-admin/platform-access";
import { listActiveCampuses } from "@/server/services/campuses/access";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const EMPTY_COUNTS: UserDirectoryCategoryCount = {
  all: 0,
  gsa: 0,
  "module-admins": 0,
  admissions: 0,
  academics: 0,
  placement: 0,
  faculty: 0,
  students: 0,
  other: 0,
};

export default async function GlobalSuperAdminUsersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const category = parseUserDirectoryCategory(first(params.category));
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);

  let directory: Awaited<ReturnType<typeof listOperationalPlatformUsers>> = {
    items: [],
    page: 1,
    pageSize: 25,
    total: 0,
    totalPages: 1,
  };
  let categoryCounts: UserDirectoryCategoryCount = EMPTY_COUNTS;
  let campuses: Awaited<ReturnType<typeof listActiveCampuses>> = [];
  let moduleAdmins: Awaited<ReturnType<typeof listModuleAdmins>> = [];
  let assignUsers: Awaited<ReturnType<typeof listPlatformUsers>> = [];
  let loadError: string | undefined;

  try {
    if (category === "module-admins") {
      const [counts, campusRows, admins, users] = await Promise.all([
        countOperationalUsersByCategory(),
        listActiveCampuses(),
        listModuleAdmins(),
        listPlatformUsers(),
      ]);
      categoryCounts = counts;
      campuses = campusRows;
      moduleAdmins = admins;
      assignUsers = users;
    } else {
      const [dir, counts, campusRows] = await Promise.all([
        listOperationalPlatformUsers({
          page,
          q: first(params.q),
          status: first(params.status),
          module: first(params.module),
          role: first(params.role),
          category,
          campusFilter: first(params.campus),
        }),
        countOperationalUsersByCategory(),
        listActiveCampuses(),
      ]);
      directory = dir;
      categoryCounts = counts;
      campuses = campusRows;
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Users could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Users"
      sidebarCurrent="users"
      description="People management: roles, campus, module access, and Module Admin assignments for the selected operational campus."
    >
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading users…</p>}>
        <SuperAdminUsersWorkspace
          category={category}
          categoryCounts={categoryCounts}
          initialUsers={directory.items}
          page={directory.page}
          pageCount={directory.totalPages}
          total={directory.total}
          campuses={campuses}
          moduleAdmins={moduleAdmins}
          assignUsers={assignUsers}
          loadError={loadError}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
