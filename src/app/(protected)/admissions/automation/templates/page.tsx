import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationTemplatesWorkspace } from "@/components/admissions/automation/templates-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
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

  return (
    <>
      <ShellPageChrome
        pageTitle="Automation"
        pageSubtitle="Templates"
      />


      <div className="space-y-6">
        <AdmissionsPageHeader title="Communication Templates" description="Email and WhatsApp message templates." />
        <AutomationNav current="templates" />
        {loadError ? <p className="text-sm text-red-700">{loadError}</p> : null}
        <AutomationTemplatesWorkspace
          templates={templates}
          canManage={ctx.canManageLeadOps}
          institutionId={ctx.session.user.institution_id}
        />
      </div>
    
    </>
  );
}
