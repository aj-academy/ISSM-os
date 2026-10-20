import { Suspense } from "react";
import { DataProtectionDrCenterWorkspace } from "@/components/super-admin/data-protection-dr-center-workspace";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { guardCanonicalGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listRecentBackupJobs } from "@/server/services/disaster-recovery/backup-inventory";
import { isDrCenterEnabled } from "@/server/services/disaster-recovery/dr-center-gate";
import { getDrCenterReadiness } from "@/server/services/disaster-recovery/readiness";

export const dynamic = "force-dynamic";

export default async function DataProtectionDisasterRecoveryPage() {
  const session = await guardCanonicalGlobalSuperAdminRoute();
  const enabled = isDrCenterEnabled();
  const readiness = getDrCenterReadiness();
  let jobs = readiness.recentJobs;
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
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Disaster Recovery"
      sidebarCurrent="data-protection-disaster-recovery"
      description="Encrypted backup readiness, coverage, and inventory. Restore execution is not available. Phase 6B worker remains flag-gated OFF."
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
