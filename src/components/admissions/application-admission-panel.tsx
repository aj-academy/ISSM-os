"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import { AdmissionCancellationForm } from "@/components/admissions/admission-cancellation-form";
import {
  confirmAdmissionAction,
  type AdmissionsConfirmationActionResult,
} from "@/server/actions/admissions-confirmations";
import {
  setApplicationAwardingUniversityAction,
  type AdmissionsAwardingUniversityActionResult,
} from "@/server/actions/admissions-awarding-universities";
import {
  ADMISSION_CONFIRMATION_STATUS_LABELS,
  ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS,
  ADMISSION_OFFER_STATUS_LABELS,
  ADMISSION_SELECTION_DECISION_LABELS,
  type AdmissionApplicationConfirmationPanel,
} from "@/types/admissions";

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

export function ApplicationAdmissionPanel({
  applicationId,
  institutionId,
  panel,
  canManage,
  awardingUniversityName,
  awardingUniversityId,
  offeringUniversities = [],
  canSetAwardingUniversity = false,
  programmeName,
  intakeName,
  offerNumber,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationConfirmationPanel;
  canManage: boolean;
  awardingUniversityName?: string | null;
  awardingUniversityId?: string | null;
  offeringUniversities?: Array<{ id: string; name: string; code: string }>;
  canSetAwardingUniversity?: boolean;
  programmeName?: string | null;
  intakeName?: string | null;
  offerNumber?: string | null;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ackUniversity, setAckUniversity] = useState(false);
  const [selectedUniversityId, setSelectedUniversityId] = useState(
    awardingUniversityId ?? "",
  );
  const { readiness, confirmation, events, cancellationContext } = panel;
  const activeConfirmed = confirmation?.status === "CONFIRMED";
  const confirmedUniversity =
    confirmation?.snapshot_awarding_university_name ?? awardingUniversityName ?? null;
  // Gate assign/confirm on the persisted application university only. Using the
  // in-progress select value here unmounted the Save form as soon as an option
  // was chosen, so the selection never reached the server.
  const persistedUniversityId = awardingUniversityId || null;
  const needsUniversityBeforeConfirm =
    canManage && panel.canConfirm && !activeConfirmed && !persistedUniversityId;

  const refreshOnOk = async (
    action: (formData: FormData) => Promise<AdmissionsConfirmationActionResult>,
    formData: FormData,
  ) => {
    const result = await action(formData);
    if (result.ok) {
      setError(null);
      setMessage(result.message);
      router.refresh();
    } else {
      setMessage(null);
      setError(result.message);
    }
    return result;
  };

  const [confirmResult, confirmAction, confirmPending] = useActionState(
    async (_prev: AdmissionsConfirmationActionResult | null, formData: FormData) =>
      refreshOnOk(confirmAdmissionAction, formData),
    null,
  );
  useActionResultToast(confirmResult);

  const [univResult, univAction, univPending] = useActionState(
    async (
      _prev: AdmissionsAwardingUniversityActionResult | null,
      formData: FormData,
    ) => {
      const result = await setApplicationAwardingUniversityAction(formData);
      if (result.ok) {
        setError(null);
        setMessage(result.message);
        router.refresh();
      } else {
        setMessage(null);
        setError(result.message);
      }
      return result;
    },
    null,
  );
  useActionResultToast(univResult);

  const checklist = [
    {
      ok: readiness.applicationReady,
      label: "Application submitted",
      detail: readiness.applicationStatus ?? "—",
    },
    {
      ok: readiness.documentsReady,
      label: "Documents complete",
      detail: readiness.documentsSummary,
    },
    {
      ok: readiness.eligibilityReady,
      label: "Eligibility",
      detail: readiness.eligibilityStatus
        ? ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[readiness.eligibilityStatus]
        : "Not reviewed",
    },
    {
      ok: readiness.assessmentReady,
      label: "Assessments",
      detail: readiness.assessmentSummary,
    },
    {
      ok: readiness.interviewReady,
      label: "Interviews",
      detail: readiness.interviewSummary,
    },
    {
      ok: readiness.selectionReady,
      label: "Selection SELECTED",
      detail: readiness.selectionDecision
        ? ADMISSION_SELECTION_DECISION_LABELS[readiness.selectionDecision]
        : "No decision",
    },
    {
      ok: readiness.offerReady,
      label: "Offer ACCEPTED",
      detail: readiness.offerNumber
        ? `${readiness.offerNumber}${
            readiness.offerStatus
              ? ` · ${ADMISSION_OFFER_STATUS_LABELS[readiness.offerStatus]}`
              : ""
          }`
        : "No accepted offer",
    },
    {
      ok: readiness.capacityReady,
      label: "Seat capacity",
      detail:
        readiness.seatCapacity == null
          ? `Unlimited · ${readiness.confirmedSeats} confirmed`
          : `${readiness.confirmedSeats} / ${readiness.seatCapacity} confirmed · ${
              readiness.remainingSeats ?? 0
            } remaining`,
    },
  ];

  return (
    <AdmissionsSectionCard
      title="Admission confirmation"
      description={
          <>
            {activeConfirmed
            ? `Confirmed as ${confirmation!.admission_number}`
            : readiness.ready
              ? "Ready to confirm admission."
              : "Complete all gates before confirming admission."}
          </>
        }
    >
      <div className="space-y-4">
        {activeConfirmed ? (
          <div
            className="rounded-lg border border-[var(--issm-green)]/35 bg-[var(--issm-green)]/5 px-4 py-3"
            role="status"
          >
            <p className="m-0 text-sm font-bold text-[var(--issm-green)]">Admission confirmed</p>
            <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
              Admission number {confirmation!.admission_number}. Proceed to student handover when
              ready.
            </p>
          </div>
        ) : null}

        {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
        {error || (confirmResult && !confirmResult.ok) ? (
          <p className="text-sm text-red-700" role="alert">
            {error ?? confirmResult?.message}
          </p>
        ) : null}

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
            Confirmation readiness
          </p>
          <ul className="divide-y divide-[var(--issm-border)] border border-[var(--issm-border)]">
            {checklist.map((item) => (
              <li
                key={item.label}
                className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm"
              >
                <div>
                  <p className="font-medium">
                    <span className={item.ok ? "text-emerald-700" : "text-amber-700"}>
                      {item.ok ? "✓" : "○"}
                    </span>{" "}
                    {item.label}
                  </p>
                  <p className="text-xs text-[var(--issm-muted)]">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          {readiness.blockers.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
              {readiness.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          ) : null}
        </div>

        {confirmation ? (
          <div className="rounded border border-[var(--issm-border)] p-3 text-sm">
            <p className="font-semibold">
              {confirmation.admission_number || "Confirmation"}{" "}
              <span className="font-normal text-[var(--issm-muted)]">
                · {ADMISSION_CONFIRMATION_STATUS_LABELS[confirmation.status]}
              </span>
            </p>
            <p className="text-xs text-[var(--issm-muted)]">
              Confirmed {formatDateTime(confirmation.confirmed_at)}
              {confirmation.snapshot_offer_number
                ? ` · Offer ${confirmation.snapshot_offer_number}`
                : ""}
              {confirmedUniversity ? ` · ${confirmedUniversity}` : ""}
            </p>
            {confirmation.outstanding_conditions ? (
              <p className="mt-2 text-sm">
                <span className="font-semibold">Outstanding conditions:</span>{" "}
                {confirmation.outstanding_conditions}
              </p>
            ) : null}
            {confirmation.cancellation_reason ? (
              <p className="mt-2 text-sm">
                <span className="font-semibold">Cancellation reason:</span>{" "}
                {confirmation.cancellation_reason}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href={`/admissions/confirmed/${confirmation.id}`}>Open</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/admissions/confirmed/${confirmation.id}/letter`}>Letter</Link>
              </Button>
            </div>
          </div>
        ) : null}

        {needsUniversityBeforeConfirm ? (
          <form data-issm-confirm="save" action={univAction} className="space-y-3 rounded border border-amber-200 bg-amber-50/40 p-3">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <p className="text-sm font-semibold text-amber-900">Assign awarding university</p>
            <p className="m-0 text-xs text-amber-900/80">
              Confirmation requires an authorized awarding university for this programme offering.
            </p>
            {offeringUniversities.length === 0 ? (
              <p className="m-0 text-sm text-amber-900">
                No ACTIVE awarding universities are mapped to this offering. Configure them in
                Admissions Setup first.
              </p>
            ) : (
              <label className="block text-xs font-semibold uppercase">
                Awarding University
                <select
                  name="awardingUniversityId"
                  required
                  value={selectedUniversityId}
                  onChange={(event) => setSelectedUniversityId(event.target.value)}
                  className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
                >
                  <option value="" disabled>
                    Select awarding university
                  </option>
                  {offeringUniversities.map((university) => (
                    <option key={university.id} value={university.id}>
                      {university.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {univResult && !univResult.ok ? (
              <p className="text-sm text-red-700" role="alert">
                {univResult.message}
              </p>
            ) : null}
            <Button
              type="submit"
              disabled={univPending || offeringUniversities.length === 0 || !canSetAwardingUniversity}
            >
              {univPending ? "Saving…" : "Save awarding university"}
            </Button>
          </form>
        ) : null}

        {canManage && panel.canConfirm && persistedUniversityId ? (
          <form data-issm-confirm="save" action={confirmAction} className="space-y-3 rounded border border-[var(--issm-border)] p-3">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <p className="text-sm font-semibold">Confirm admission</p>
            <dl className="grid gap-2 rounded border border-[var(--issm-border)] bg-[var(--issm-surface)] p-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase text-[var(--issm-muted)]">Programme</dt>
                <dd className="m-0 font-medium">{programmeName || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-[var(--issm-muted)]">Intake</dt>
                <dd className="m-0 font-medium">{intakeName || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-[var(--issm-muted)]">Awarding University</dt>
                <dd className="m-0 font-medium">{awardingUniversityName || "Not selected"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase text-[var(--issm-muted)]">Accepted Offer</dt>
                <dd className="m-0 font-medium">{offerNumber || readiness.offerNumber || "—"}</dd>
              </div>
            </dl>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                required
                checked={ackUniversity}
                onChange={(event) => setAckUniversity(event.target.checked)}
                className="mt-1"
              />
              <span>I confirm that the programme and awarding university are correct.</span>
            </label>
            <p className="text-xs text-[var(--issm-muted)]">
              Issues an ISSM-ADMNO admission number. Does not create a student record.
            </p>
            <label className="block text-xs font-semibold uppercase">
              Remarks
              <textarea
                name="remarks"
                rows={2}
                className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
              />
            </label>
            <Button type="submit" disabled={confirmPending}>
              {confirmPending ? "Confirming…" : "Confirm admission"}
            </Button>
          </form>
        ) : null}

        {canManage && activeConfirmed && confirmation ? (
          <AdmissionCancellationForm
            confirmationId={confirmation.id}
            applicationId={applicationId}
            institutionId={institutionId}
            context={cancellationContext ?? null}
            compact
          />
        ) : null}

        {events.length > 0 ? (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Confirmation history
            </p>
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
            </ul>
          </div>
        ) : null}
      </div>
    </AdmissionsSectionCard>
  );
}
