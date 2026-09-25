import { DashboardShell } from "@/components/layout/dashboard-shell";
import { InterviewsWorkspace } from "@/components/admissions/interviews-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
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
    filterRaw === "mine" || filterRaw === "upcoming" ? filterRaw : ("all" as const);

  let loadError: string | undefined;
  let interviews: Awaited<ReturnType<typeof listInterviews>> = [];

  if (configured) {
    try {
      interviews = await listInterviews({ mineOnly: filter === "mine" });
      if (filter === "upcoming") {
        const now = Date.now();
        interviews = interviews.filter((row) => {
          if (row.status === "IN_PROGRESS") return true;
          if (row.status !== "SCHEDULED") return false;
          const scheduled = new Date(row.scheduled_at).getTime();
          return Number.isFinite(scheduled) ? scheduled >= now - 60 * 60 * 1000 : true;
        });
      }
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
    <DashboardShell
      title="Interviews"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="interviews"
      module="ADMISSIONS"
      pageSubtitle="Schedule, evaluate, and finalize admissions interviews"
    >
      <InterviewsWorkspace
        interviews={interviews}
        filter={filter}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </DashboardShell>
  );
}
