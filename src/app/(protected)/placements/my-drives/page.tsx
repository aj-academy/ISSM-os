import { StudentMyDrivesWorkspace } from "@/components/placement/student-my-drives-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listStudentEligibleOpenDrives } from "@/server/services/placement/registrations";

export const dynamic = "force-dynamic";

export default async function PlacementsMyDrivesPage() {
  await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: Awaited<ReturnType<typeof listStudentEligibleOpenDrives>> = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      rows = await listStudentEligibleOpenDrives();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Open drives could not be loaded.";
    }
  }

  return (
    <>

      <StudentMyDrivesWorkspace rows={rows} configured={configured} loadError={loadError} />
    
    </>
  );
}
