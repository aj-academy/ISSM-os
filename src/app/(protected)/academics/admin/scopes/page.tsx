import { AcademicsTeamWorkspace } from "@/components/academic/academics-team-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listAcademicsTeam } from "@/server/services/academic-mapping/staff-invite";
import type { AcademicsTeamMember } from "@/types/academics-staff";

export const dynamic = "force-dynamic";

export default async function CoordinatorScopesPage() {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let members: AcademicsTeamMember[] = [];
  let options = {
    programmes: [] as Awaited<ReturnType<typeof listAcademicSelectOptions>>["programmes"],
    academicYears: [] as Awaited<ReturnType<typeof listAcademicSelectOptions>>["academicYears"],
    batches: [] as Awaited<ReturnType<typeof listAcademicSelectOptions>>["batches"],
    semesters: [] as Awaited<ReturnType<typeof listAcademicSelectOptions>>["semesters"],
    sections: [] as Awaited<ReturnType<typeof listAcademicSelectOptions>>["sections"],
  };

  if (configured) {
    try {
      const loaded = await listAcademicSelectOptions();
      options = {
        programmes: loaded.programmes,
        academicYears: loaded.academicYears,
        batches: loaded.batches,
        semesters: loaded.semesters,
        sections: loaded.sections,
      };
      members = await listAcademicsTeam();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Staff access could not be loaded.";
      members = [];
    }
  } else {
    loadError = "Database is not configured.";
  }

  return (
    <AcademicsTeamWorkspace
      members={members}
      loadError={loadError}
      options={options}
    />
  );
}
