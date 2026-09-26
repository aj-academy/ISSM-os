import Link from "next/link";
import { AdmissionsEmptyState, AdmissionsPageHeader, AdmissionsSectionCard } from "@/components/admissions/ui";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getAdmissionsDashboardContext } from "@/server/services/admissions/memberships";

export const dynamic = "force-dynamic";

export default async function AdmissionsActivitiesPage() {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const context = configured
    ? await getAdmissionsDashboardContext().catch(() => null)
    : null;
  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? (ctx.canManageTeam ? "Admin" : "Admissions");

  return (
    <DashboardShell
      title="Calls / Activities"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="activities"
      module="ADMISSIONS"
      pageSubtitle="CRM Operations"
      institutionLabel={context?.institutionName}
      institutionShortName={context?.institutionShortName}
    >
      <AdmissionsPageHeader
        title="Calls / Activities"
        description="Call logging and activity tracking are planned for the CRM Operations phase."
      />
      <AdmissionsSectionCard title="Coming in CRM Operations Phase">
        <AdmissionsEmptyState
          title="Call activity is not available yet"
          description="This screen is reserved for call logging, task activity, and counsellor activity timelines. Existing lead follow-ups remain available under Leads."
          action={
            <Button asChild variant="outline">
              <Link href="/admissions/leads?queue=NEEDS_FOLLOW_UP">Open follow-ups</Link>
            </Button>
          }
        />
      </AdmissionsSectionCard>
    </DashboardShell>
  );
}
