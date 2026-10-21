import { Suspense } from "react";
import { DataProtectionDrCenterWorkspace } from "@/components/super-admin/data-protection-dr-center-workspace";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { guardCanonicalGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listRecentBackupJobs } from "@/server/services/disaster-recovery/backup-inventory";
import {
  listOpenBackupAlerts,
  listRecentRestoreDrills,
} from "@/server/services/disaster-recovery/dr-center-inventory";
import { isDrCenterEnabled } from "@/server/services/disaster-recovery/dr-center-gate";
import { getDrCenterReadiness } from "@/server/services/disaster-recovery/readiness";

export const dynamic = "force-dynamic";

export default async function DataProtectionDisasterRecoveryPage() {
  const session = await guardCanonicalGlobalSuperAdminRoute();
  const enabled = isDrCenterEnabled();
  let jobs = [] as ReturnType<typeof getDrCenterReadiness>["recentJobs"];
  let drills = [] as ReturnType<typeof getDrCenterReadiness>["recentRestoreDrills"];
  let alerts = [] as ReturnType<typeof getDrCenterReadiness>["openAlerts"];
  let jobsMessage: string | null = null;

  if (enabled) {
    try {
      const inventory = await listRecentBackupJobs(25);
      jobs = inventory.items;
      if (inventory.code === "UNAVAILABLE") {
        jobsMessage = inventory.message;
      }
    } catch (error) {
      jobsMessage = isAppError(error)
        ? error.safeMessage
        : "Backup inventory could not be loaded.";
    }
    try {
      const drillInventory = await listRecentRestoreDrills();
      drills = drillInventory.items;
      if (drillInventory.code === "UNAVAILABLE" && !jobsMessage) {
        jobsMessage = drillInventory.message;
      }
    } catch {
      // Soft-fail: drills optional until Phase 6C SQL applied.
    }
    try {
      const alertInventory = await listOpenBackupAlerts();
      alerts = alertInventory.items;
    } catch {
      // Soft-fail: alerts optional until Phase 6C SQL applied.
    }
  }

  const readiness = getDrCenterReadiness({
    recentJobs: jobs,
    recentRestoreDrills: drills,
    openAlerts: alerts,
  });

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Disaster Recovery"
      sidebarCurrent="data-protection-disaster-recovery"
      description="Encrypted backup readiness, restore drills, RPO/RTO targets, and alerts. Restore execution is not available. Phase 6C flags remain OFF."
    >
      <Suspense
        fallback={
          <p className="rounded-[12px] border border-[var(--issm-line)] bg-white px-4 py-8 text-center text-sm text-muted-foreground">
            Loading disaster recovery…
          </p>
        }
      >
        <DataProtectionDrCenterWorkspace
          readiness={readiness}
          jobs={jobs}
          jobsMessage={jobsMessage}
          enabled={enabled}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}
