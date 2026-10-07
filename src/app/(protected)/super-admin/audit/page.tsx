import { Suspense } from "react";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminAuditWorkspace } from "@/components/super-admin/audit-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { isPlatformAuditAction } from "@/lib/super-admin/kpi-definitions";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listPlatformAuditLogs } from "@/server/services/global-admin/audit";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function GlobalSuperAdminAuditPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const q = first(params.q)?.trim() || undefined;
  const actionRaw = first(params.action);
  const areaRaw = first(params.area);
  const actor = first(params.actor);
  const fromDate = first(params.from);
  const toDate = first(params.to);
  const page = Number(first(params.page) ?? "1");

  const area =
    areaRaw === "Platform" ||
    areaRaw === "Academics" ||
    areaRaw === "Admissions" ||
    areaRaw === "Placements"
      ? areaRaw
      : "ALL";

  let initial: Awaited<ReturnType<typeof listPlatformAuditLogs>> = {
    items: [],
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
    actors: [],
  };
  let loadError: string | undefined;
  try {
    initial = await listPlatformAuditLogs({
      q,
      action: actionRaw && isPlatformAuditAction(actionRaw) ? actionRaw : undefined,
      area,
      actorUserId: actor && actor !== "ALL" ? actor : undefined,
      from: fromDate ? `${fromDate}T00:00:00.000Z` : undefined,
      to: toDate ? `${toDate}T23:59:59.999Z` : undefined,
      page,
      pageSize: 20,
    });
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Audit activity could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Audit"
      sidebarCurrent="audit"
      description="Platform governance history for module access, module admins, and user status changes."
    >
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading audit…</p>}>
        <SuperAdminAuditWorkspace initial={initial} loadError={loadError} />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
