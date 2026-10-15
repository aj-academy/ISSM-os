import { Suspense } from "react";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminModuleAccessWorkspace } from "@/components/super-admin/module-access-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listOperationalPlatformUsers } from "@/server/services/global-admin/platform-access";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function GlobalSuperAdminModuleAccessPage({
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
  let loadError: string | undefined;
  try {
    directory = await listOperationalPlatformUsers({
      page,
      q: first(params.q),
    });
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Module access could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Module Access"
      sidebarCurrent="module-access"
      description="Grant or revoke product-module entry for people on the selected campus. Module Admin assignment is managed separately under Admins."
    >
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading module access…</p>}>
        <SuperAdminModuleAccessWorkspace
          users={directory.items}
          page={directory.page}
          pageCount={directory.totalPages}
          total={directory.total}
          loadError={loadError}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
