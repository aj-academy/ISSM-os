import { AcademicsTeamWorkspace } from "@/components/academic/academics-team-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listAcademicsTeam } from "@/server/services/academic-mapping/staff-invite";
import type { AcademicsTeamMember } from "@/types/academics-staff";

export const dynamic = "force-dynamic";

export default async function CoordinatorScopesPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let members: AcademicsTeamMember[] = [];
  const options = await listAcademicSelectOptions();

  if (configured) {
    try {
      members = await listAcademicsTeam();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Staff access could not be loaded.";
    }
  } else {
    loadError = "Database is not configured.";
  }

  return (
    <AcademicsTeamWorkspace
      members={members}
      loadError={loadError}
      options={{
        programmes: options.programmes,
        academicYears: options.academicYears,
        batches: options.batches,
        semesters: options.semesters,
        sections: options.sections,
      }}
    />
  );
}
