import { CampusTransferQueue } from "@/components/academic/campus-transfer-queue";
import { StudentsSectionNav } from "@/components/academic/students-section-nav";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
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
    loadError = "This page cannot be loaded right now. Try again later or contact your administrator.";
  } else {
    try {
      rows = await listReadyCampusTransfers();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Campus transfers could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Campus Transfers"
      backFallbackHref="/academics/admin/students"
      subnav={<StudentsSectionNav active="transfers" />}
    >
      <p className="m-0 text-[13px] text-[var(--issm-muted)]">
        Students moving into this campus. Set up those waiting for allocation. Completed transfers
        stay here as history.
      </p>
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {configured && !loadError ? (
        <AdmissionsSectionCard title="Transfers">
          <CampusTransferQueue rows={rows} loadSetup={loadCampusTransferSetup} />
        </AdmissionsSectionCard>
      ) : null}
    </AcademicsDeskPageChrome>
  );
}
