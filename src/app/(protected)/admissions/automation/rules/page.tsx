import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { AutomationRulesWorkspace } from "@/components/admissions/automation/rules-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAutomationRules } from "@/server/services/admissions/communications/rules";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationRulesPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let rules: Awaited<ReturnType<typeof listAutomationRules>> = [];
  let templates: Awaited<ReturnType<typeof listCommunicationTemplates>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      [rules, templates] = await Promise.all([listAutomationRules(), listCommunicationTemplates()]);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Rules could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can manage automation rules.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="Rules" />
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="Automation Rules"
          description="When an admissions event happens, choose the channel and message template."
        />
        <AutomationNav current="rules" />
        {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
        <AutomationRulesWorkspace
          rules={rules}
          templates={templates}
          canManage={ctx.canManageLeadOps}
        />
      </AutomationShell>
    </>
  );
}
