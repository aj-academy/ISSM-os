import { AdmissionsCommandCenter } from "@/components/admissions/command-center";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getAdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";
import { getAdmissionsDashboardContext } from "@/server/services/admissions/memberships";

export const dynamic = "force-dynamic";

export default async function AdmissionsDashboardPage() {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const [context, metrics] = configured
    ? await Promise.all([
        getAdmissionsDashboardContext().catch((error) => {
          loadError = isAppError(error)
            ? error.safeMessage
            : "Admissions dashboard could not be loaded.";
          return null;
        }),
        getAdmissionsCommandCenterMetrics().catch((error) => {
          if (!loadError) {
            loadError = isAppError(error)
              ? error.safeMessage
              : "Command Center metrics could not be loaded.";
          }
          return null;
        }),
      ])
    : [null, null];
  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? (ctx.canManageTeam ? "Admin" : "Admissions");

  return (
    <DashboardShell
      title="Admissions"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="dashboard"
      module="ADMISSIONS"
      pageSubtitle="Admission Command Center"
      institutionLabel={context?.institutionName}
      institutionShortName={context?.institutionShortName}
    >
      <AdmissionsCommandCenter
        metrics={metrics}
        roleLabel={roleLabel}
        institutionName={context?.institutionName ?? "Current institution"}
        institutionShortName={context?.institutionShortName}
        canManageTeam={ctx.canManageTeam}
        canManageLeads={ctx.canManageLeads}
        canManageSetup={ctx.canManageSetup}
        configured={configured}
        loadError={loadError}
      />
    </DashboardShell>
  );
}
