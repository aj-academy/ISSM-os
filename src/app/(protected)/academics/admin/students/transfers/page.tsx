import { CampusTransferQueue } from "@/components/academic/campus-transfer-queue";
import { StudentsSectionNav } from "@/components/academic/students-section-nav";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getCampusTransferSetup } from "@/server/services/campuses/transfer-allocation";
import { listReadyCampusTransfers } from "@/server/services/campuses/transfer";

export const dynamic = "force-dynamic";

export default async function CampusTransfersPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);

  async function loadCampusTransferSetup(transferId: string) {
    "use server";
    try {
      const setup = await getCampusTransferSetup(transferId);
      return { ok: true as const, setup };
    } catch (error) {
      const message = isAppError(error)
        ? error.safeMessage
        : "Campus transfer setup could not be loaded.";
      return { ok: false as const, message };
    }
  }

  const configured = isPublicSupabaseConfigured();
  let rows: Awaited<ReturnType<typeof listReadyCampusTransfers>> = [];
  let loadError: string | undefined;

  if (!configured) {
    loadError = "Database is not configured.";
  } else {
    try {
      rows = await listReadyCampusTransfers();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Campus transfers could not be loaded.";
    }
  }

  return (
    <div className="space-y-4">
      <StudentsSectionNav active="transfers" />
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Campus Transfers</h1>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Students moving into this campus. Set up those waiting for allocation. Completed
          transfers stay here as history.
        </p>
      </div>
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {configured && !loadError ? (
        <CampusTransferQueue rows={rows} loadSetup={loadCampusTransferSetup} />
      ) : null}
    </div>
  );
}
