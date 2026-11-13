import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { InterviewsWorkspace } from "@/components/admissions/interviews-workspace";
import { retainAllowedIds } from "@/lib/admissions/command-center-filters";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { normalizeOperationalQueueUniversityId } from "@/lib/admissions/operational-queue";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import { listAwardingUniversities } from "@/server/services/admissions/awarding-universities";
import { listInterviews } from "@/server/services/admissions/interviews";

export const dynamic = "force-dynamic";

export default async function AdmissionsInterviewsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const filterRaw = typeof params.filter === "string" ? params.filter : "all";
  const filter =
    filterRaw === "mine" || filterRaw === "assigned" || filterRaw === "upcoming"
      ? filterRaw === "assigned"
        ? ("mine" as const)
        : (filterRaw as "mine" | "upcoming")
      : ("all" as const);
  const awardingRaw = Array.isArray(params.awardingUniversityId)
    ? params.awardingUniversityId[0]
    : params.awardingUniversityId;
  const awardingUniversityId = normalizeOperationalQueueUniversityId(awardingRaw);

  let loadError: string | undefined;
  let interviews: Awaited<ReturnType<typeof listInterviews>> = [];
  let universities: Array<{ id: string; name: string }> = [];

  if (configured) {
    try {
      const [univRows, drill, interviewRows] = await Promise.all([
        listAwardingUniversities({ status: "ACTIVE" }).catch(() => [] as typeof universities),
        commandCenterDrillDownForParams(params),
        listInterviews({
          mineOnly: filter === "mine",
          upcomingOnly: filter === "upcoming",
          awardingUniversityId,
        }),
      ]);
      universities = univRows.map((row) => ({ id: row.id, name: row.name }));
      interviews = retainAllowedIds(
        interviewRows,
        (row) => row.application_id,
        drill ? drill.applicationIds : null,
      );
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Interviews could not be loaded.";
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
        pageTitle="Interviews"
      />


      <InterviewsWorkspace
        interviews={interviews}
        filter={filter}
        universities={universities}
        awardingUniversityId={awardingUniversityId}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    
    </>
  );
}
