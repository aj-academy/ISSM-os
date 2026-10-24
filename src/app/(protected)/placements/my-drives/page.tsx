import { StudentMyDrivesWorkspace } from "@/components/placement/student-my-drives-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { readStudentOpenOpportunities } from "@/server/services/placement/registrations";

export const dynamic = "force-dynamic";

export default async function PlacementsMyDrivesPage() {
  await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: Awaited<ReturnType<typeof readStudentOpenOpportunities>>["rows"] = [];
  let loadError: string | undefined;
  let identityNotice: string | null = null;

  if (configured) {
    try {
      const read = await readStudentOpenOpportunities();
      rows = read.rows;
      identityNotice = read.identityNotice;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Opportunities could not be loaded. Please try again.";
    }
  }

  return (
    <>

      <StudentMyDrivesWorkspace
        rows={rows}
        configured={configured}
        loadError={loadError}
        identityNotice={identityNotice}
      />
    
    </>
  );
}
