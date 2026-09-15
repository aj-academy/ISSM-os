import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { ImportWorkspace } from "@/components/people/import-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getImportJob, listImportJobs } from "@/server/services/imports/jobs";
import type { ImportJob, ImportJobRow } from "@/types/people";

export const dynamic = "force-dynamic";

export default async function StudentImportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const jobId = typeof params.jobId === "string" ? params.jobId : "";
  const configured = isPublicSupabaseConfigured();
  let jobs: ImportJob[] = [];
  let currentJob: ImportJob | null = null;
  let rows: ImportJobRow[] = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      jobs = (await listImportJobs("STUDENT")) as ImportJob[];
      if (jobId) {
        const detail = await getImportJob(jobId);
        currentJob = detail.job as ImportJob;
        rows = detail.rows as ImportJobRow[];
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Import jobs could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Import students"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="students" />}
    >
      <ImportWorkspace
        type="STUDENT"
        configured={configured}
        loadError={loadError}
        jobs={jobs}
        currentJob={currentJob}
        rows={rows}
      />
    </DashboardShell>
  );
}
