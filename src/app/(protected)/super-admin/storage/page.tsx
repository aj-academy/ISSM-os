import { Suspense } from "react";
import { IssmLoader } from "@/components/ux/issm-loader";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import {
  PlatformStorageWorkspace,
  type PlatformStorageFilesListResult,
  type PlatformStorageOverviewDto,
} from "@/components/super-admin/platform-storage-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  getPlatformStorageOverview,
  listPlatformStorageFiles,
} from "@/server/services/global-admin/platform-storage";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const EMPTY_OVERVIEW: PlatformStorageOverviewDto = {
  totals: {
    fileStorageBytes: 0,
    documentsBytes: 0,
    imagesBytes: 0,
    otherBytes: 0,
    fileCount: 0,
  },
  byModule: {
    academics: null,
    admissions: null,
    placements: null,
    platform: { bytes: 0, fileCount: 0 },
  },
  buckets: [],
};

const EMPTY_FILES: PlatformStorageFilesListResult = {
  items: [],
  page: 1,
  pageSize: 20,
  total: 0,
  totalPages: 1,
};

export default async function GlobalSuperAdminStoragePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const q = first(params.q)?.trim() || undefined;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);

  let overview = EMPTY_OVERVIEW;
  let files = EMPTY_FILES;
  let loadError: string | undefined;

  try {
    const [overviewResult, filesResult] = await Promise.all([
      getPlatformStorageOverview(),
      listPlatformStorageFiles({ q, page, pageSize: 20 }),
    ]);
    overview = overviewResult;
    files = filesResult;
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Storage information could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Storage"
      sidebarCurrent="storage"
    >
      <Suspense fallback={<IssmLoader variant="section" label="Loading storage…" className="min-h-[28rem]" />}>
        <PlatformStorageWorkspace overview={overview} files={files} loadError={loadError} />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
