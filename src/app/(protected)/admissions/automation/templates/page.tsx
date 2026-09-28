import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationTemplatesWorkspace } from "@/components/admissions/automation/templates-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationTemplatesPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let templates: Awaited<ReturnType<typeof listCommunicationTemplates>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      templates = await listCommunicationTemplates();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Templates could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can manage templates.";
  }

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
      pageSubtitle="Templates"
    >
      <div className="space-y-6">
        <AdmissionsPageHeader title="Communication Templates" description="Email and WhatsApp message templates." />
        <AutomationNav current="templates" />
        {loadError ? <p className="text-sm text-red-700">{loadError}</p> : null}
        <AutomationTemplatesWorkspace templates={templates} canManage={ctx.canManageLeadOps} />
      </div>
    </DashboardShell>
  );
}
