import { Suspense } from "react";
import { IssmLoader } from "@/components/ux/issm-loader";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminAuditWorkspace } from "@/components/super-admin/audit-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { isAuditCategory, type AuditCategory } from "@/lib/super-admin/audit-catalogue";
import { isOsModule } from "@/lib/modules/catalog";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  AUDIT_TRAIL_DEFAULT_PAGE_SIZE,
  listPlatformAuditLogs,
} from "@/server/services/global-admin/audit";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

function resolveCategory(
  categoryRaw: string | undefined,
  areaRaw: string | undefined,
): AuditCategory {
  if (categoryRaw && isAuditCategory(categoryRaw)) return categoryRaw;
  if (areaRaw === "Platform" || areaRaw === "Super Admin") return "SUPER_ADMIN";
  if (areaRaw === "Academics") return "ACADEMICS";
  if (areaRaw === "Admissions") return "ADMISSIONS";
  if (areaRaw === "Placements" || areaRaw === "Placement") return "PLACEMENT";
  if (areaRaw === "Campus" || areaRaw === "Campus / Organization") return "CAMPUS";
  if (areaRaw === "System") return "SYSTEM";
  return "ALL";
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
  const category = resolveCategory(first(params.category), first(params.area));
  const actor = first(params.actor);
  const role = first(params.role);
  const campus = first(params.campus);
  const moduleRaw = first(params.module);
  const fromDate = first(params.from);
  const toDate = first(params.to);
  const page = Number(first(params.page) ?? "1");

  let initial: Awaited<ReturnType<typeof listPlatformAuditLogs>> = {
    items: [],
    page: 1,
    pageSize: AUDIT_TRAIL_DEFAULT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
    timeZone: null,
    actors: [],
    campuses: [],
    filterActions: [],
    roles: [],
  };
  let loadError: string | undefined;
  try {
    initial = await listPlatformAuditLogs({
      q,
      action: actionRaw && actionRaw !== "ALL" ? actionRaw : undefined,
      category,
      actorUserId: actor && actor !== "ALL" ? actor : undefined,
      role: role && role !== "ALL" ? role : undefined,
      campusId: campus && campus !== "ALL" ? campus : undefined,
      module: moduleRaw && moduleRaw !== "ALL" && isOsModule(moduleRaw) ? moduleRaw : undefined,
      from: fromDate ? `${fromDate}T00:00:00.000Z` : undefined,
      to: toDate ? `${toDate}T23:59:59.999Z` : undefined,
      page,
      pageSize: AUDIT_TRAIL_DEFAULT_PAGE_SIZE,
    });
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Audit activity could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Audit Trail"
      sidebarCurrent="audit"
    >
      <Suspense fallback={<IssmLoader variant="section" label="Loading audit…" className="min-h-[28rem]" />}>
        <SuperAdminAuditWorkspace initial={initial} loadError={loadError} />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
