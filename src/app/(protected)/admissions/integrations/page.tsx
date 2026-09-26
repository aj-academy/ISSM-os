import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsIntegrationsWorkspace } from "@/components/admissions/integrations-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listIntegrations } from "@/server/services/admissions/integrations";

export const dynamic = "force-dynamic";

export default async function AdmissionsIntegrationsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let integrations: Awaited<ReturnType<typeof listIntegrations>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      integrations = await listIntegrations();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Integrations could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can view lead source integrations.";
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title="Integrations"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="integrations"
      module="ADMISSIONS"
      pageSubtitle="Lead source integrations"
    >
      <div className="space-y-6">
        <AdmissionsPageHeader
          title="Lead Source Integrations"
          description="Meta, Google Ads, Google Sheets, Website API, and Excel/CSV all feed one common intake engine."
        />
        <AdmissionsIntegrationsWorkspace
          integrations={integrations}
          canConfigure={ctx.canManageLeadOps}
          configured={configured}
          loadError={loadError}
          roleLabel={roleLabel}
        />
      </div>
    </DashboardShell>
  );
}
