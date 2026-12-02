import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsTeamWorkspace } from "@/components/admissions/team-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionsListQuerySchema } from "@/lib/validation/admissions";
import { guardAdmissionsSuperAdminRoute } from "@/server/authz/admissions";
import {
  getAdmissionsStaffStatusCounts,
  listAdmissionsStaffMemberships,
} from "@/server/services/admissions/memberships";
import { listAdmissionsStaffReassignmentTargets } from "@/server/services/admissions/staff-removal";
import { canVerifyAdmissionsStaffIdentity } from "@/server/services/admissions/staff-invite";
import { searchAdmissionsEligibleUsers } from "@/server/services/admissions/users";
import type {
  AdmissionLeadEligibleCounsellor,
  AdmissionsEligibleUser,
  AdmissionsStaffMembershipListItem,
  AdmissionsStaffStatusCounts,
} from "@/types/admissions";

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
  let reassignmentTargets: AdmissionLeadEligibleCounsellor[] = [];
  let statusCounts: AdmissionsStaffStatusCounts | null = null;
  let canVerifyIdentity = false;
  let loadError: string | undefined;

  if (configured) {
    try {
      const [list, eligible, counts, targets, canVerify] = await Promise.all([
        listAdmissionsStaffMemberships(query),
        searchAdmissionsEligibleUsers({ page: 1, pageSize: 100, search: "" }),
        getAdmissionsStaffStatusCounts(),
        listAdmissionsStaffReassignmentTargets(),
        canVerifyAdmissionsStaffIdentity(ctx.session),
      ]);
      rows = list.items;
      total = list.total;
      eligibleUsers = eligible.items;
      statusCounts = counts;
      reassignmentTargets = targets;
      canVerifyIdentity = canVerify;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Admissions team could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Team Access" />
      <AdmissionsTeamWorkspace
        rows={rows}
        total={total}
        page={query.page}
        pageSize={query.pageSize}
        search={query.search}
        status={query.status}
        eligibleUsers={eligibleUsers}
        reassignmentTargets={reassignmentTargets}
        statusCounts={statusCounts}
        configured={configured}
        canVerifyIdentity={canVerifyIdentity}
        loadError={loadError}
      />
    </>
  );
}
