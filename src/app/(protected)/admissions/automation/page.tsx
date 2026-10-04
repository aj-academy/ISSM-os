import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav, AutomationOverviewCards } from "@/components/admissions/automation/automation-nav";
import { AdmissionsEmptyState, AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  return (
    <>
      <ShellPageChrome
        pageTitle="Automation"
        pageSubtitle="Communications automation"
      />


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
    
    </>
  );
}
