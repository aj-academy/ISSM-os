import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { StaffWellbeingDashboard } from "@/components/wellbeing/staff-wellbeing-dashboard";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listStaffMoodInstitutionSummary } from "@/server/services/wellbeing/mood-checkin";

export const dynamic = "force-dynamic";

export default async function SuperAdminStaffWellbeingPage() {
  const session = await guardGlobalSuperAdminRoute();
  const summary = await listStaffMoodInstitutionSummary();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Staff Wellbeing"
      sidebarCurrent="staff-wellbeing"
      description="Institution participation and aggregated mood trends. Individual responses stay private."
    >
      <StaffWellbeingDashboard
        days={summary.days}
        timeZone={summary.timeZone}
        fromDate={summary.fromDate}
        toDate={summary.toDate}
        statusMessage={summary.message}
      />
    </GlobalSuperAdminPageShell>
  );
}
