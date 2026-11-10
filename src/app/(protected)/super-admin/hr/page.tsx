import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminHrWorkspace } from "@/components/super-admin/hr-workspace";
import { getEsslProviderConfig } from "@/lib/hr/essl-provider";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listHrEmployees } from "@/server/services/hr/employees";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminHrPage() {
  const session = await guardGlobalSuperAdminRoute();
  let schemaStatus: Awaited<ReturnType<typeof listHrEmployees>>["status"] = "SCHEMA_NOT_APPLIED";
  let employees: Awaited<ReturnType<typeof listHrEmployees>>["employees"] = [];
  let schemaMessage =
    "HR schema migration is prepared but not applied. DEMO ONLY / NOT PRODUCTION READY.";

  try {
    const listed = await listHrEmployees();
    schemaStatus = listed.status;
    employees = listed.employees;
    schemaMessage = listed.message ?? schemaMessage;
  } catch (error) {
    schemaStatus = "ERROR";
    schemaMessage = isAppError(error)
      ? error.safeMessage
      : "HR employee directory could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="HR / Biometric"
      sidebarCurrent="hr"
      description="Employee master and biometric attendance import foundation. Not Production ready. Live eSSL sync is not connected."
    >
      <SuperAdminHrWorkspace
        schemaStatus={schemaStatus}
        schemaMessage={schemaMessage}
        employees={employees}
        essl={getEsslProviderConfig()}
      />
    </GlobalSuperAdminPageShell>
  );
}
