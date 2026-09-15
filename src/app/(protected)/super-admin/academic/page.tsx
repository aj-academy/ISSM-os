import { AcademicWorkspace } from "@/components/academic/academic-workspace";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicMasters, listMasterOptions } from "@/server/services/academic-masters/list";
import { ACADEMIC_TABS, type AcademicTab, type MasterOption } from "@/types/academic-masters";

export const dynamic = "force-dynamic";

function isAcademicTab(value: string | undefined): value is AcademicTab {
  return ACADEMIC_TABS.includes(value as AcademicTab);
}

export default async function AcademicMastersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const tab = isAcademicTab(String(params.tab ?? "")) ? (params.tab as AcademicTab) : "programmes";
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
  let options: {
    programmes: MasterOption[];
    academicYears: MasterOption[];
    batches: Array<MasterOption & { programmeId: string }>;
    semesters: Array<MasterOption & { programmeId: string }>;
  } = {
    programmes: [],
    academicYears: [],
    batches: [],
    semesters: [],
  };

  if (configured) {
    try {
      const [list, loadedOptions] = await Promise.all([
        listAcademicMasters(tab, query),
        listMasterOptions(),
      ]);
      rows = list.items as Record<string, string | number | null>[];
      total = list.total;
      options = loadedOptions;
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Academic masters could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Academic Masters"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="academic" />}
    >
      <AcademicWorkspace
        tab={tab}
        rows={rows}
        total={total}
        page={query.page}
        pageSize={query.pageSize}
        search={query.search}
        status={query.status}
        configured={configured}
        loadError={loadError}
        options={options}
      />
    </DashboardShell>
  );
}
