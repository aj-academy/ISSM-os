import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsLeadImportsWorkspace } from "@/components/admissions/lead-imports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS, ADMISSION_LEAD_SOURCES } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listEligibleCounsellors } from "@/server/services/admissions/lead-assignment";
import { listLeadImportBatches } from "@/server/services/admissions/lead-import";

export const dynamic = "force-dynamic";

export default async function AdmissionsLeadImportsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let batches: Awaited<ReturnType<typeof listLeadImportBatches>> = [];
  let staffById = new Map<string, string>();
  let staffOptions: Array<{ id: string; full_name: string; email: string }> = [];

  if (configured) {
    try {
      const [batchRows, staff] = await Promise.all([
        listLeadImportBatches(),
        listEligibleCounsellors(),
      ]);
      batches = batchRows;
      staffOptions = staff.map((person) => ({
        id: person.id,
        full_name: person.full_name,
        email: person.email,
      }));
      staffById = new Map(staff.map((person) => [person.id, person.full_name]));
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Import batches could not be loaded.";
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <>
      <ShellPageChrome
        pageTitle="Lead Imports"
        pageSubtitle="CSV / Excel intake"
      />


      <AdmissionsLeadImportsWorkspace
        batches={batches}
        staffNamesById={Object.fromEntries(staffById)}
        staffOptions={staffOptions}
        sources={ADMISSION_LEAD_SOURCES}
        canManageLeadOps={ctx.canManageLeadOps}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    
    </>
  );
}
