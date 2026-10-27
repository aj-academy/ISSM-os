import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApplicantAssessmentMonitoringPanel } from "@/components/admissions/applicant-assessment-monitoring-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  ADMISSION_APPLICATION_STATUS_LABELS,
  admissionApplicantDisplayName,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getApplicant } from "@/server/services/admissions/applicants";
import { listApplicationsForApplicant } from "@/server/services/admissions/applications";

export const dynamic = "force-dynamic";

export default async function AdmissionsApplicantDetailPage({
  params,
}: {
  params: Promise<{ applicantId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { applicantId } = await params;
  const configured = isPublicSupabaseConfigured();
  if (!configured) notFound();

  let applicant: Awaited<ReturnType<typeof getApplicant>> | null = null;
  let applications: Awaited<ReturnType<typeof listApplicationsForApplicant>> = [];
  try {
    [applicant, applications] = await Promise.all([
      getApplicant(applicantId),
      listApplicationsForApplicant(applicantId),
    ]);
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  return (
    <>
      <ShellPageChrome
        pageTitle="Applicant"
      />


      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/admissions/applications">Back to applications</Link>
          </Button>
          {ctx.canManageApplications ? (
            <Button asChild>
              <Link href={`/admissions/applications?applicantSearch=${encodeURIComponent(applicant.email)}`}>
                New application for this applicant
              </Link>
            </Button>
          ) : null}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{admissionApplicantDisplayName(applicant)}</CardTitle>
            <CardDescription>Status: {applicant.status}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm md:grid-cols-2">
            <p>
              <span className="font-semibold">Email:</span> {applicant.email}
            </p>
            <p>
              <span className="font-semibold">Mobile:</span> {applicant.mobile}
            </p>
            <p>
              <span className="font-semibold">Alternate mobile:</span>{" "}
              {applicant.alternate_mobile ?? "—"}
            </p>
            <p>
              <span className="font-semibold">Date of birth:</span>{" "}
              {applicant.date_of_birth ?? "—"}
            </p>
          </CardContent>
        </Card>

        {ctx.canManageApplications ? (
          <ApplicantAssessmentMonitoringPanel applicantId={applicant.id} />
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Applications</CardTitle>
            <CardDescription>
              {applications.length} application{applications.length === 1 ? "" : "s"} for this
              applicant
            </CardDescription>
          </CardHeader>
          <CardContent>
            {applications.length === 0 ? (
              <p className="text-sm text-[var(--issm-muted)]">
                No applications yet for this applicant.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--issm-border)] rounded border border-[var(--issm-border)]">
                {applications.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 text-sm"
                  >
                    <div>
                      <p className="font-mono text-xs">{row.application_number}</p>
                      <p className="font-semibold">
                        {row.programme_code} — {row.programme_name}
                      </p>
                      <p className="text-[var(--issm-muted)]">
                        {row.intake_name} · {ADMISSION_APPLICATION_STATUS_LABELS[row.status]}
                      </p>
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admissions/applications/${row.id}`}>Open</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    
    </>
  );
}
