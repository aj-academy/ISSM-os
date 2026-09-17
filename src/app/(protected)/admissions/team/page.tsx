import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsTeamWorkspace } from "@/components/admissions/team-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionsListQuerySchema } from "@/lib/validation/admissions";
import { guardAdmissionsSuperAdminRoute } from "@/server/authz/admissions";
import { listAdmissionsStaffMemberships } from "@/server/services/admissions/memberships";
import { searchAdmissionsEligibleUsers } from "@/server/services/admissions/users";
import type { AdmissionsEligibleUser, AdmissionsStaffMembershipListItem } from "@/types/admissions";

export const dynamic = "force-dynamic";

export default async function AdmissionsTeamPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsSuperAdminRoute();
  const params = await searchParams;
  const query = admissionsListQuerySchema.parse({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status,
  });
  const configured = isPublicSupabaseConfigured();
  let rows: AdmissionsStaffMembershipListItem[] = [];
  let total = 0;
  let eligibleUsers: AdmissionsEligibleUser[] = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      const [list, eligible] = await Promise.all([
        listAdmissionsStaffMemberships(query),
        searchAdmissionsEligibleUsers({ page: 1, pageSize: 100, search: "" }),
      ]);
      rows = list.items;
      total = list.total;
      eligibleUsers = eligible.items;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Admissions team could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Team Access"
      roleLabel="Super Admin"
      userName={ctx.session.user.full_name}
      sidebarCurrent="team"
      module="ADMISSIONS"
      pageSubtitle="Admissions staff memberships"
    >
      <AdmissionsTeamWorkspace
        rows={rows}
        total={total}
        page={query.page}
        pageSize={query.pageSize}
        search={query.search}
        status={query.status}
        eligibleUsers={eligibleUsers}
        configured={configured}
        loadError={loadError}
      />
    </DashboardShell>
  );
}
