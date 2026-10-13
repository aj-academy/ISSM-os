import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdmissionCancellationForm } from "@/components/admissions/admission-cancellation-form";
import { AdmissionTransferPanel } from "@/components/admissions/admission-transfer-panel";
import { ApplicationStudentHandoverPanel } from "@/components/admissions/application-student-handover-panel";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSION_CONFIRMATION_STATUS_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  getAdmissionCancellationContext,
  getAdmissionConfirmation,
} from "@/server/services/admissions/admission-confirmations";
import {
  getStudentHandover,
  getStudentHandoverReadiness,
} from "@/server/services/admissions/student-handover";

export const dynamic = "force-dynamic";

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function confirmationCampusSnapshotLabel(confirmation: {
  snapshot_campus_name?: string | null;
  snapshot_campus_code?: string | null;
}) {
  const row = confirmation as {
    snapshot_campus_name?: string | null;
    snapshot_campus_code?: string | null;
  };
  const name = row.snapshot_campus_name?.trim() ?? "";
  if (name) return name;
  const code = row.snapshot_campus_code?.trim() ?? "";
  return code || "—";
}

export default async function AdmissionsConfirmationDetailPage({
  params,
}: {
  params: Promise<{ confirmationId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { confirmationId } = await params;
  const configured = isPublicSupabaseConfigured();

  if (!configured) {
    notFound();
  }

  let detail: Awaited<ReturnType<typeof getAdmissionConfirmation>>;
  let readiness: Awaited<ReturnType<typeof getStudentHandoverReadiness>>;
  let cancellationContext: Awaited<ReturnType<typeof getAdmissionCancellationContext>>;
  let handoverEvents: Awaited<ReturnType<typeof getStudentHandover>>["events"] = [];
  try {
    [detail, readiness, cancellationContext] = await Promise.all([
      getAdmissionConfirmation(confirmationId),
      getStudentHandoverReadiness(confirmationId),
      getAdmissionCancellationContext(confirmationId),
    ]);
    handoverEvents = (await getStudentHandover(confirmationId)).events;
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  const { confirmation, events, letterHtml } = detail;
  const handoverPanel = {
    readiness,
    handover: readiness.handover,
    events: handoverEvents,
    canExecute: readiness.canExecute,
  };
  return (
    <>
      <ShellPageChrome
        pageTitle="Admission confirmation"
      />


      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/admissions/confirmed">Back to confirmed</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/admissions/applications/${confirmation.application_id}`}>
              View application
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/admissions/confirmed/${confirmation.id}/letter`}>
              Printable letter
            </Link>
          </Button>
          {handoverPanel.handover?.student_profile_id ? (
            <Button asChild variant="outline">
              <Link
                href={`/academics/admin/students/${handoverPanel.handover.student_profile_id}`}
              >
                Student profile
              </Link>
            </Button>
          ) : null}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{confirmation.admission_number}</CardTitle>
            <CardDescription>
              {ADMISSION_CONFIRMATION_STATUS_LABELS[confirmation.status]} · Offer{" "}
              {confirmation.snapshot_offer_number} (v{confirmation.snapshot_offer_version})
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm md:grid-cols-2">
            <p>
              <span className="font-semibold">Applicant:</span>{" "}
              {confirmation.applicant_name || confirmation.snapshot_applicant_name || "—"}
            </p>
            <p>
              <span className="font-semibold">Application:</span>{" "}
              {confirmation.application_number ||
                confirmation.snapshot_application_number ||
                "—"}
            </p>
            <p>
              <span className="font-semibold">Campus:</span>{" "}
              {confirmationCampusSnapshotLabel(confirmation)}
            </p>
            <p>
              <span className="font-semibold">Awarding University:</span>{" "}
              {confirmation.snapshot_awarding_university_name ||
                confirmation.snapshot_awarding_university_code ||
                "—"}
            </p>
            <p>
              <span className="font-semibold">Programme:</span>{" "}
              {confirmation.programme_name || confirmation.snapshot_programme_name || "—"}
            </p>
            <p>
              <span className="font-semibold">Confirmed:</span>{" "}
              {formatDateTime(confirmation.confirmed_at)}
            </p>
            <p>
              <span className="font-semibold">Intake:</span>{" "}
              {confirmation.snapshot_intake_name || "—"}
            </p>
            <p>
              <span className="font-semibold">Cycle:</span>{" "}
              {confirmation.snapshot_cycle_name || "—"}
            </p>
            {confirmation.outstanding_conditions ? (
              <p className="md:col-span-2">
                <span className="font-semibold">Outstanding conditions:</span>{" "}
                {confirmation.outstanding_conditions}
              </p>
            ) : null}
            {confirmation.confirmation_remarks ? (
              <p className="md:col-span-2">
                <span className="font-semibold">Remarks:</span>{" "}
                {confirmation.confirmation_remarks}
              </p>
            ) : null}
            {confirmation.cancellation_reason ? (
              <p className="md:col-span-2">
                <span className="font-semibold">Cancellation reason:</span>{" "}
                {confirmation.cancellation_reason}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <ApplicationStudentHandoverPanel
          applicationId={confirmation.application_id}
          institutionId={ctx.session.user.institution_id}
          panel={handoverPanel}
          canManage={ctx.canManageConfirmations}
        />

        {handoverPanel.handover?.student_profile_id ? (
          <AdmissionTransferPanel
            studentProfileId={handoverPanel.handover.student_profile_id}
            studentName={
              confirmation.applicant_name || confirmation.snapshot_applicant_name || "Student"
            }
            snapshotCampusName={confirmation.snapshot_campus_name}
            snapshotCampusCode={confirmation.snapshot_campus_code}
            session={ctx.session}
          />
        ) : null}

        {ctx.canManageConfirmations && confirmation.status === "CONFIRMED" ? (
          <Card>
            <CardHeader>
              <CardTitle>Cancel admission</CardTitle>
              <CardDescription>
                Soft-cancels this confirmation. After student handover, Academic Enrollment is
                closed explicitly while Student identity and history are preserved.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <AdmissionCancellationForm
                confirmationId={confirmation.id}
                applicationId={confirmation.application_id}
                institutionId={ctx.session.user.institution_id}
                context={cancellationContext}
              />
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Letter preview</CardTitle>
            <CardDescription>Durable confirmation letter HTML snapshot.</CardDescription>
          </CardHeader>
          <CardContent>
            {letterHtml ? (
              <iframe
                title="Admission confirmation letter preview"
                srcDoc={letterHtml}
                className="min-h-[28rem] w-full rounded border border-[var(--issm-border)] bg-white"
              />
            ) : (
              <p className="text-sm text-[var(--issm-muted)]">No letter stored.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>History</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {events.map((event) => (
                <li key={event.id} className="border-b border-[var(--issm-border)] pb-2">
                  <p className="font-medium">{event.event_type.replaceAll("_", " ")}</p>
                  <p className="text-xs text-[var(--issm-muted)]">
                    {formatDateTime(event.performed_at)}
                    {event.reason ? ` · ${event.reason}` : ""}
                    {event.remarks ? ` · ${event.remarks}` : ""}
                  </p>
                </li>
              ))}
              {events.length === 0 ? (
                <li className="text-[var(--issm-muted)]">No events recorded.</li>
              ) : null}
            </ul>
          </CardContent>
        </Card>
      </div>
    
    </>
  );
}
