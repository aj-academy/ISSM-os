import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import type { AcademicsDeskSubnavItem } from "@/components/academics/desk/academics-desk-subnav";
import { ImportWorkspace } from "@/components/people/import-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { getImportJob, listImportJobs } from "@/server/services/imports/jobs";
import type { FlaggedImportEmail, ImportRowsPage } from "@/lib/imports/import-rows";
import type { ImportJob } from "@/types/people";

export const dynamic = "force-dynamic";

const FACULTY_IMPORT_SUBNAV: AcademicsDeskSubnavItem[] = [
  { kind: "link", href: "/academics/admin/faculty", label: "Faculty", exact: true },
  { kind: "link", href: "/academics/admin/faculty/import", label: "Import Faculty" },
];

export default async function FacultyImportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const deskAuthPromise = resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" });
  const params = await searchParams;
  const jobId = typeof params.jobId === "string" ? params.jobId : "";
  const historyPage = Number(typeof params.historyPage === "string" ? params.historyPage : "1") || 1;
  const configured = isPublicSupabaseConfigured();
  let jobs: ImportJob[] = [];
  let jobsTotal = 0;
  let currentJob: ImportJob | null = null;
  let firstPage: ImportRowsPage | null = null;
  let flaggedEmails: FlaggedImportEmail[] = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      const history = await listImportJobs("FACULTY", { page: historyPage, pageSize: 20 });
      jobs = history.items as ImportJob[];
      jobsTotal = history.total;
      if (jobId) {
        const detail = await getImportJob(jobId);
        currentJob = detail.job;
        firstPage = detail.firstPage;
        flaggedEmails = detail.flaggedEmails;
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Import jobs could not be loaded.";
    }
  }

  const deskAuth = await deskAuthPromise;

  return (
    <AcademicsDeskPageChrome
      title="Import Faculty"
      backFallbackHref="/academics/admin/faculty"
      subnavItems={FACULTY_IMPORT_SUBNAV}
      subnavAriaLabel="Faculty"
    >
      <ImportWorkspace
        type="FACULTY"
        configured={configured}
        loadError={loadError}
        jobs={jobs}
        jobsTotal={jobsTotal}
        jobsPage={historyPage}
        jobsPageSize={20}
        currentJob={currentJob}
        firstPage={firstPage}
        flaggedEmails={flaggedEmails}
        deskAuthKey={deskAuth.authKey}
      />
    </AcademicsDeskPageChrome>
  );
}
