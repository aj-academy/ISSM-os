import { AcademicsTeamWorkspace } from "@/components/academic/academics-team-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicReportFilterOptions } from "@/server/services/academic-mapping/options";
import { listAcademicsTeam } from "@/server/services/academic-mapping/staff-invite";
import type { AcademicsTeamMember } from "@/types/academics-staff";

export const dynamic = "force-dynamic";

export default async function CoordinatorScopesPage() {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let members: AcademicsTeamMember[] = [];
  let options = {
    programmes: [] as Awaited<ReturnType<typeof listAcademicReportFilterOptions>>["programmes"],
    academicYears: [] as Awaited<
      ReturnType<typeof listAcademicReportFilterOptions>
    >["academicYears"],
    batches: [] as Awaited<ReturnType<typeof listAcademicReportFilterOptions>>["batches"],
    semesters: [] as Awaited<ReturnType<typeof listAcademicReportFilterOptions>>["semesters"],
    sections: [] as Awaited<ReturnType<typeof listAcademicReportFilterOptions>>["sections"],
  };

  if (configured) {
    try {
      // Team roster is required. Invite wizard filters use the slim reportFilters shape
      // (no subjects/faculty RPC) so this page does not double the full select-options stampede
      // that previously competed with listAcademicsTeam under Prod pressure.
      const [optionsSettled, teamSettled] = await Promise.allSettled([
        listAcademicReportFilterOptions(),
        listAcademicsTeam(),
      ]);
      if (optionsSettled.status === "fulfilled") {
        const loaded = optionsSettled.value;
        options = {
          programmes: loaded.programmes,
          academicYears: loaded.academicYears,
          batches: loaded.batches,
          semesters: loaded.semesters,
          sections: loaded.sections,
        };
      }
      if (teamSettled.status === "fulfilled") {
        members = teamSettled.value;
      } else {
        const error = teamSettled.reason;
        loadError = isAppError(error) ? error.safeMessage : "Staff access could not be loaded.";
        members = [];
      }
      // Options are invite-wizard enrichment only — never blank the team desk when they fail.
      if (optionsSettled.status === "rejected" && !loadError) {
        loadError = undefined;
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Staff access could not be loaded.";
      members = [];
    }
  } else {
    loadError = "This page cannot be loaded right now. Try again later or contact your administrator.";
  }

  return (
    <AcademicsTeamWorkspace
      members={members}
      loadError={loadError}
      options={options}
    />
  );
}
