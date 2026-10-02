import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AutomationNav, AutomationOverviewCards } from "@/components/admissions/automation/automation-nav";
import { AdmissionsEmptyState, AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title="Automation"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="automation"
      module="ADMISSIONS"
      pageSubtitle="Communications automation"
    >
      <div className="space-y-6">
        <AdmissionsPageHeader
          title="Communications Automation"
          description="Rules, templates, channels, and outbound job operations for Admissions."
        />
        <AutomationNav current="overview" />
        {!configured ? (
          <AdmissionsEmptyState
            title="Database is not configured"
            description="Connect Supabase before managing communications automation."
          />
        ) : !ctx.canManageLeadOps ? (
          <AdmissionsEmptyState
            title="Automation management is restricted"
            description="Only Admissions Admin or Manager can manage rules, templates, and channels."
          />
        ) : (
          <AutomationOverviewCards />
        )}
      </div>
    </DashboardShell>
  );
}
