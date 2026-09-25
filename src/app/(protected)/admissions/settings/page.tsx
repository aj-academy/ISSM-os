import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsSetupWorkspace } from "@/components/admissions/setup-workspace";
import { DocumentsSetupPanel } from "@/components/admissions/documents-setup-panel";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsSetupRoute } from "@/server/authz/admissions";
import { listDocumentRequirementsForOffering } from "@/server/services/admissions/document-requirements";
import { listDocumentTypes } from "@/server/services/admissions/document-types";
import {
  listAdmissionCycles,
  listAdmissionIntakes,
  listAdmissionProgramOfferings,
  listCanonicalProgrammeOptions,
} from "@/server/services/admissions/masters";

export const dynamic = "force-dynamic";

export default async function AdmissionsSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsSetupRoute();
  const params = await searchParams;
  const cycleId = typeof params.cycleId === "string" ? params.cycleId : "";
  const intakeId = typeof params.intakeId === "string" ? params.intakeId : "";
  const offeringId = typeof params.offeringId === "string" ? params.offeringId : "";
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let cycles: Awaited<ReturnType<typeof listAdmissionCycles>>["rows"] = [];
  let intakes: Awaited<ReturnType<typeof listAdmissionIntakes>>["rows"] = [];
  let offerings: Awaited<ReturnType<typeof listAdmissionProgramOfferings>>["rows"] = [];
  let programmes: Awaited<ReturnType<typeof listCanonicalProgrammeOptions>> = [];
  let documentTypes: Awaited<ReturnType<typeof listDocumentTypes>>["rows"] = [];
  let requirements: Awaited<ReturnType<typeof listDocumentRequirementsForOffering>> = [];

  if (configured) {
    try {
      const cycleResult = await listAdmissionCycles({ page: 1, pageSize: 50, status: "ALL" });
      cycles = cycleResult.rows;
      const effectiveCycleId =
        cycleId && cycles.some((cycle) => cycle.id === cycleId)
          ? cycleId
          : (cycles[0]?.id ?? "");
      if (effectiveCycleId) {
        intakes = (
          await listAdmissionIntakes({
            page: 1,
            pageSize: 50,
            status: "ALL",
            cycleId: effectiveCycleId,
          })
        ).rows;
      }
      const effectiveIntakeId =
        intakeId && intakes.some((intake) => intake.id === intakeId)
          ? intakeId
          : (intakes[0]?.id ?? "");
      if (effectiveIntakeId) {
        offerings = (
          await listAdmissionProgramOfferings({
            page: 1,
            pageSize: 50,
            status: "ALL",
            intakeId: effectiveIntakeId,
          })
        ).rows;
      }
      programmes = await listCanonicalProgrammeOptions();
      documentTypes = (
        await listDocumentTypes({ page: 1, pageSize: 100, status: "ALL" })
      ).rows;
      const effectiveOfferingId =
        offeringId && offerings.some((offering) => offering.id === offeringId)
          ? offeringId
          : (offerings[0]?.id ?? "");
      if (effectiveOfferingId) {
        requirements = await listDocumentRequirementsForOffering(effectiveOfferingId);
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Admissions Setup could not be loaded.";
    }
  }

  const selectedCycleId =
    cycleId && cycles.some((cycle) => cycle.id === cycleId) ? cycleId : (cycles[0]?.id ?? "");
  const selectedIntakeId =
    intakeId && intakes.some((intake) => intake.id === intakeId)
      ? intakeId
      : (intakes[0]?.id ?? "");
  const selectedOfferingId =
    offeringId && offerings.some((offering) => offering.id === offeringId)
      ? offeringId
      : (offerings[0]?.id ?? "");

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title="Admissions Setup"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="settings"
      module="ADMISSIONS"
      pageSubtitle="Cycles, intakes, programme offerings and documents"
    >
      <div className="space-y-8">
        <AdmissionsSetupWorkspace
          cycles={cycles}
          intakes={
            selectedCycleId
              ? intakes.filter((intake) => intake.admission_cycle_id === selectedCycleId)
              : []
          }
          offerings={
            selectedIntakeId
              ? offerings.filter((offering) => offering.admission_intake_id === selectedIntakeId)
              : []
          }
          programmes={programmes}
          selectedCycleId={selectedCycleId}
          selectedIntakeId={selectedIntakeId}
          institutionId={ctx.session.user.institution_id}
          configured={configured}
          loadError={loadError}
          roleLabel={roleLabel}
        />
        {configured && !loadError ? (
          <DocumentsSetupPanel
            documentTypes={documentTypes}
            requirements={
              selectedOfferingId
                ? requirements.filter(
                    (row) => row.admission_program_offering_id === selectedOfferingId,
                  )
                : []
            }
            offerings={
              selectedIntakeId
                ? offerings.filter((offering) => offering.admission_intake_id === selectedIntakeId)
                : offerings
            }
            selectedOfferingId={selectedOfferingId}
            institutionId={ctx.session.user.institution_id}
          />
        ) : null}
      </div>
    </DashboardShell>
  );
}
