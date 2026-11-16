import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { notFound } from "next/navigation";
import { AdmissionCancellationForm } from "@/components/admissions/admission-cancellation-form";
import {
  AdmissionConfirmationDetailWorkspace,
  type ConfirmationTimelineEvent,
} from "@/components/admissions/admission-confirmation-detail-workspace";
import { AdmissionTransferPanel } from "@/components/admissions/admission-transfer-panel";
import { ApplicationStudentHandoverPanel } from "@/components/admissions/application-student-handover-panel";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  getAdmissionCancellationContext,
  getAdmissionConfirmation,
} from "@/server/services/admissions/admission-confirmations";
import {
  getStudentHandover,
  getStudentHandoverReadiness,
} from "@/server/services/admissions/student-handover";
import { getStudentCurrentCampusLabel } from "@/server/services/campuses/transfer-display";
import { listStudentCampusTransferHistory } from "@/server/services/campuses/transfer";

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
  const name = confirmation.snapshot_campus_name?.trim() ?? "";
  if (name) return name;
  const code = confirmation.snapshot_campus_code?.trim() ?? "";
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

  const studentProfileId = handoverPanel.handover?.student_profile_id ?? null;
  let currentCampusLabel = "Not assigned";
  const timeline: ConfirmationTimelineEvent[] = [];

  for (const event of events) {
    timeline.push({
      id: event.id,
      source: "confirmation",
      label: event.event_type.replaceAll("_", " "),
      at: event.performed_at,
      atLabel: formatDateTime(event.performed_at),
      detail: [event.reason, event.remarks].filter(Boolean).join(" · ") || null,
    });
  }
  for (const event of handoverEvents) {
    timeline.push({
      id: event.id,
      source: "handover",
      label: event.event_type.replaceAll("_", " "),
      at: event.performed_at,
      atLabel: formatDateTime(event.performed_at),
      detail: [event.reason, event.remarks].filter(Boolean).join(" · ") || null,
    });
  }

  if (studentProfileId) {
    try {
      currentCampusLabel = await getStudentCurrentCampusLabel(studentProfileId);
    } catch {
      currentCampusLabel = "Not assigned";
    }
    try {
      const transfers = await listStudentCampusTransferHistory(studentProfileId);
      for (const row of transfers) {
        const at = row.completedAt ?? row.effectiveOn ?? confirmation.confirmed_at;
        timeline.push({
          id: row.id,
          source: "transfer",
          label: `Campus transfer ${row.status.replaceAll("_", " ").toLowerCase()}`,
          at,
          atLabel: formatDateTime(at),
          detail: [row.fromCampusName, row.toCampusName].filter(Boolean).join(" → ") || null,
        });
      }
    } catch {
      // Timeline remains confirmation + handover only when transfer history is unavailable.
    }
  }

  const admissionCampus = confirmationCampusSnapshotLabel(confirmation);

  return (
    <>
      <ShellPageChrome pageTitle="Admission confirmation" />

      <AdmissionConfirmationDetailWorkspace
        summary={{
          id: confirmation.id,
          admissionNumber: confirmation.admission_number,
          status: confirmation.status,
          applicantName:
            confirmation.applicant_name || confirmation.snapshot_applicant_name || "—",
          applicationId: confirmation.application_id,
          applicationNumber:
            confirmation.application_number ||
            confirmation.snapshot_application_number ||
            "—",
          programmeName:
            confirmation.programme_name || confirmation.snapshot_programme_name || "—",
          intakeName: confirmation.snapshot_intake_name || "—",
          cycleName: confirmation.snapshot_cycle_name || "—",
          awardingUniversity:
            confirmation.snapshot_awarding_university_name ||
            confirmation.snapshot_awarding_university_code ||
            "—",
          admissionCampus,
          currentCampus: currentCampusLabel,
          confirmedAtLabel: formatDateTime(confirmation.confirmed_at),
          offerNumber: confirmation.snapshot_offer_number,
          offerVersion: confirmation.snapshot_offer_version,
          outstandingConditions: confirmation.outstanding_conditions,
          remarks: confirmation.confirmation_remarks,
          cancellationReason: confirmation.cancellation_reason,
          studentProfileId,
        }}
        handoverStatus={handoverPanel.handover?.status ?? null}
        timeline={timeline}
        canManageConfirmations={ctx.canManageConfirmations}
        handoverPanel={
          <ApplicationStudentHandoverPanel
            applicationId={confirmation.application_id}
            institutionId={ctx.session.user.institution_id}
            panel={handoverPanel}
            canManage={ctx.canManageConfirmations}
          />
        }
        transferPanel={
          studentProfileId ? (
            <AdmissionTransferPanel
              studentProfileId={studentProfileId}
              studentName={
                confirmation.applicant_name ||
                confirmation.snapshot_applicant_name ||
                "Student"
              }
              snapshotCampusName={confirmation.snapshot_campus_name}
              snapshotCampusCode={confirmation.snapshot_campus_code}
              session={ctx.session}
            />
          ) : null
        }
        cancellationForm={
          ctx.canManageConfirmations && confirmation.status === "CONFIRMED" ? (
            <AdmissionCancellationForm
              confirmationId={confirmation.id}
              applicationId={confirmation.application_id}
              institutionId={ctx.session.user.institution_id}
              context={cancellationContext}
            />
          ) : null
        }
        letterPreview={
          letterHtml ? (
            <iframe
              title="Admission confirmation letter preview"
              srcDoc={letterHtml}
              className="min-h-[28rem] w-full rounded border border-[var(--issm-line)] bg-white"
            />
          ) : (
            <p className="m-0 text-sm text-[var(--issm-muted)]">No letter stored.</p>
          )
        }
      />
    </>
  );
}
