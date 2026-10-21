import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import {
  AutomationNav,
  AutomationOverviewCards,
} from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { AdmissionsEmptyState, AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  getAutomationOverviewStatus,
  type AutomationOverviewStatus,
} from "@/server/services/admissions/communications/automation-overview";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let overview: AutomationOverviewStatus | null = null;
  let loadError: string | undefined;

  if (configured && ctx.canManageLeadOps) {
    try {
      overview = await getAutomationOverviewStatus();
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Operational snapshot could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="Communications automation" />
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="Communications Automation"
          description="Rules, templates, channels, and outbound job health for this institution."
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
          <>
            {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
            <AutomationOverviewCards overview={overview} />
          </>
        )}
      </AutomationShell>
    </>
  );
}
