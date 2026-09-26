import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsIntakeHistoryWorkspace } from "@/components/admissions/intake-history-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listIntakeHistory } from "@/server/services/admissions/integrations";

export const dynamic = "force-dynamic";

export default async function AdmissionsIntakeHistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();

  const filters = {
    provider: typeof params.provider === "string" ? params.provider : "",
    status: typeof params.status === "string" ? params.status : "",
    integrationId: typeof params.integrationId === "string" ? params.integrationId : "",
  };

  let loadError: string | undefined;
  let events: Awaited<ReturnType<typeof listIntakeHistory>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      events = await listIntakeHistory({
        provider: filters.provider || null,
        status: filters.status || null,
        integrationId: filters.integrationId || null,
        limit: 200,
      });
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Intake history could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can view intake history.";
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title="Intake Monitor"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="integrations"
      module="ADMISSIONS"
      pageSubtitle="Data Intake Monitor"
    >
      <div className="space-y-6">
        <AdmissionsPageHeader
          title="Data Intake Monitor"
          description="Unified history of Meta, Google Ads, Sheets, Website API, and manual import intake attempts."
        />
        <AdmissionsIntakeHistoryWorkspace
          events={events}
          filters={filters}
          configured={configured}
          loadError={loadError}
          roleLabel={roleLabel}
        />
      </div>
    </DashboardShell>
  );
}
