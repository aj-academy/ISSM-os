import { Suspense } from "react";
import { DataProtectionTrashWorkspace } from "@/components/super-admin/data-protection-trash-workspace";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { parseDeletedLeadTrashList } from "@/lib/data-protection/lead-restore";
import {
  isCentralizedTrashModuleFilter,
  type CentralizedTrashModuleFilter,
} from "@/lib/data-protection/trash-registry";
import { isAppError } from "@/lib/errors/app-error";
import { guardCanonicalGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  listCentralizedTrash,
  type CentralizedTrashList,
} from "@/server/services/data-protection/centralized-trash";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const EMPTY: CentralizedTrashList = {
  ...parseDeletedLeadTrashList({
    code: "OK",
    summary: {
      totalDeleted: 0,
      eligible: 0,
      recentlyDeleted: 0,
      restored: 0,
      conflicts: 0,
    },
    total: 0,
    limit: 25,
    offset: 0,
    items: [],
    institutions: [],
    deletedBy: [],
    campusSupported: false,
  }),
  moduleFilter: "ALL",
  items: [],
  supportedModules: ["ALL", "ADMISSIONS"],
  coverageNote:
    "Recoverable coverage is limited to Admissions leads. Academics, Placements, students, and fees remain unsupported or protected.",
};

export default async function DataProtectionTrashPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardCanonicalGlobalSuperAdminRoute();
  const params = await searchParams;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const pageSize = 25;
  const statusRaw = first(params.status);
  const sortRaw = first(params.sort);
  const moduleRaw = first(params.module) ?? "ALL";
  const moduleFilter: CentralizedTrashModuleFilter = isCentralizedTrashModuleFilter(moduleRaw)
    ? moduleRaw
    : "ALL";
  const status =
    statusRaw === "ELIGIBLE" || statusRaw === "ALREADY_RESTORED" || statusRaw === "CONFLICT"
      ? statusRaw
      : "ALL";
  const sort =
    sortRaw === "deleted_asc" || sortRaw === "reference" ? sortRaw : "deleted_desc";
  const institution = first(params.institution);
  const deletedBy = first(params.deletedBy);

  let initial = EMPTY;
  let loadError: string | undefined;
  try {
    initial = await listCentralizedTrash({
      module: moduleFilter,
      search: first(params.q)?.trim() || undefined,
      institutionId: institution && institution !== "ALL" ? institution : undefined,
      deletedBy: deletedBy && deletedBy !== "ALL" ? deletedBy : undefined,
      deletedFrom: first(params.from) || undefined,
      deletedTo: first(params.to) || undefined,
      status,
      sort,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Trash records could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Trash & Recovery"
      sidebarCurrent="data-protection-trash"
    >
      <Suspense
        fallback={
          <p className="rounded-[12px] border border-[var(--issm-line)] bg-white px-4 py-8 text-center text-sm text-muted-foreground">
            Loading trash…
          </p>
        }
      >
        <DataProtectionTrashWorkspace
          initial={initial}
          loadError={loadError}
          page={page}
          pageSize={pageSize}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
