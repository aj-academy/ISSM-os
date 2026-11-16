import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { StaffWellbeingDashboard } from "@/components/wellbeing/staff-wellbeing-dashboard";
import { isStaffMoodCheckinEnabled } from "@/lib/wellbeing/staff-mood-feature";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listStaffMoodInstitutionSummary } from "@/server/services/wellbeing/mood-checkin";

export const dynamic = "force-dynamic";

export default async function SuperAdminStaffWellbeingPage() {
  const session = await guardGlobalSuperAdminRoute();

  if (!isStaffMoodCheckinEnabled()) {
    return (
      <GlobalSuperAdminPageShell
        session={session}
        title="Staff Wellbeing"
        sidebarCurrent="staff-wellbeing"
        description="Institution participation and aggregated mood trends. Individual responses stay private."
      >
        <StaffWellbeingDashboard
          days={[]}
          timeZone="Asia/Kolkata"
          fromDate="—"
          toDate="—"
          statusMessage="Staff mood check-in is disabled until authorized activation (ISSM_STAFF_MOOD_CHECKIN_ENABLED)."
        />
      </GlobalSuperAdminPageShell>
    );
  }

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
