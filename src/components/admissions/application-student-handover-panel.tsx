"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  handoverConfirmedAdmissionAction,
  resolveHandoverReviewAction,
  retryStudentHandoverAction,
  type AdmissionsStudentHandoverActionResult,
} from "@/server/actions/admissions-student-handover";
import {
  ADMISSION_IDENTITY_RESOLUTION_STATUS_LABELS,
  ADMISSION_STUDENT_HANDOVER_STATUS_LABELS,
  type AdmissionApplicationHandoverPanel,
  type AdmissionHandoverArtifactState,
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

function artifactLabel(state: AdmissionHandoverArtifactState | undefined) {
  switch (state) {
    case "CREATED":
      return "Created";
    case "LINKED":
      return "Created / linked";
    case "NOT_CREATED":
      return "Not created";
    default:
      return "Unknown";
  }
}

export function ApplicationStudentHandoverPanel({
  applicationId,
  institutionId,
  panel,
  canManage,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationHandoverPanel;
  canManage: boolean;
}) {
  const router = useRouter();
  const { readiness, handover, events } = panel;
  const confirmationId = readiness.confirmationId;
  const reconciliation = readiness.reconciliation;
  const needsRetry =
    handover?.status === "NEEDS_RETRY" ||
    handover?.status === "FAILED" ||
    handover?.status === "PENDING";
  const showRetry =
    canManage && confirmationId && readiness.canExecute && needsRetry && !!handover;
  const showFirstRun =
    canManage && confirmationId && readiness.canExecute && !handover;
  const showReview = canManage && confirmationId && handover?.status === "NEEDS_REVIEW";

  const [reviewResult, reviewAction, reviewPending] = useActionState(
    async (_prev: AdmissionsStudentHandoverActionResult | null, formData: FormData) => {
      const next = await resolveHandoverReviewAction(formData);
      router.refresh();
      return next;
    },
    null,
  );

  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsStudentHandoverActionResult | null, formData: FormData) => {
      const isRetry = formData.get("retry") === "true";
      const next = isRetry
        ? await retryStudentHandoverAction(formData)
        : await handoverConfirmedAdmissionAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );

  return (
    <AdmissionsSectionCard
      title="Student handover"
      description="Create or link the canonical user and student profile, then enrol into Academics.
          Placement records are not created here. Incomplete handovers can be safely retried —
          do not delete the User to recover."
    >
      <div className="space-y-4">
        {handover?.status === "COMPLETED" ? (
          <div
            className="rounded-lg border border-[var(--issm-green)]/35 bg-[var(--issm-green)]/5 px-4 py-3"
            role="status"
          >
            <p className="m-0 text-sm font-bold text-[var(--issm-green)]">Handover completed</p>
            <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
              The applicant is now an Academics student. Placement is not created here.
            </p>
            <ul className="m-0 mt-3 space-y-1.5 p-0 text-[13px] text-[var(--issm-ink)]">
              <li className="list-none">
                <span className="font-semibold">User</span>
                {" · "}
                {artifactLabel(reconciliation?.userState)}
              </li>
              <li className="list-none">
                <span className="font-semibold">Student profile</span>
                {" · "}
                {artifactLabel(reconciliation?.studentProfileState)}
              </li>
              <li className="list-none">
                <span className="font-semibold">Academic enrollment</span>
                {" · "}
                {artifactLabel(reconciliation?.academicEnrollmentState)}
              </li>
            </ul>
          </div>
        ) : null}

        <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 p-3 text-sm">
          <p className="font-semibold">{readiness.summary}</p>
          {readiness.admissionNumber ? (
            <p className="mt-1 text-xs text-[var(--issm-muted)]">
              Admission {readiness.admissionNumber}
              {readiness.registerNumberPreview
                ? ` → register ${readiness.registerNumberPreview}`
                : ""}
            </p>
          ) : null}
          {readiness.identity ? (
            <p className="mt-2 text-xs uppercase tracking-wide text-[var(--issm-muted)]">
              Identity:{" "}
              {ADMISSION_IDENTITY_RESOLUTION_STATUS_LABELS[readiness.identity.status]}
              {readiness.identity.matchedBy
                ? ` · ${readiness.identity.matchedBy.replaceAll("_", " ")}`
                : ""}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-[var(--issm-muted)]">
            Academic mapping: {readiness.mappingPresent ? "Configured" : "Missing"}
          </p>
        </div>

        {reconciliation || handover ? (
          <div className="space-y-2 rounded border border-[var(--issm-border)] p-3 text-sm">
            <p className="font-semibold">
              Student Handover:{" "}
              {handover
                ? ADMISSION_STUDENT_HANDOVER_STATUS_LABELS[handover.status]
                : "Not started"}
            </p>
            <dl className="grid gap-2 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  User
                </dt>
                <dd>{artifactLabel(reconciliation?.userState)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Student Profile
                </dt>
                <dd>{artifactLabel(reconciliation?.studentProfileState)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Academic Enrollment
                </dt>
                <dd>{artifactLabel(reconciliation?.academicEnrollmentState)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Attempts
                </dt>
                <dd>
                  {reconciliation?.attemptCount ?? handover?.attempt_count ?? 0}
                  {reconciliation?.lastAttemptAt
                    ? ` · last ${formatDateTime(reconciliation.lastAttemptAt)}`
                    : ""}
                </dd>
              </div>
            </dl>
            {handover?.failure_reason || reconciliation?.failureReason ? (
              <p className="text-sm text-red-700">
                Failure:{" "}
                {handover?.failure_code || reconciliation?.failureCode
                  ? `${handover?.failure_code ?? reconciliation?.failureCode}: `
                  : ""}
                {handover?.failure_reason ?? reconciliation?.failureReason}
              </p>
            ) : null}
            {handover?.student_profile_id ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button asChild variant="outline">
                  <Link href={`/academics/admin/students/${handover.student_profile_id}`}>
                    Open student profile
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link
                    href={`/academics/admin/students/${handover.student_profile_id}/academic`}
                  >
                    Academic enrolment
                  </Link>
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {readiness.blockers.length > 0 ? (
          <ul className="space-y-1 text-sm text-red-700">
            {readiness.blockers.map((blocker) => (
              <li key={blocker.code}>
                <span className="font-mono text-xs">{blocker.code}</span> — {blocker.message}
              </li>
            ))}
          </ul>
        ) : null}

        {readiness.identityNotes.length > 0 ? (
          <ul className="space-y-1 text-xs text-[var(--issm-muted)]">
            {readiness.identityNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}

        {showFirstRun ? (
          <form action={action} className="space-y-3 rounded border border-[var(--issm-border)] p-3">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="confirmationId" value={confirmationId} />
            <p className="text-sm font-semibold">Execute student handover</p>
            <p className="text-xs text-[var(--issm-muted)]">
              Provisions a STUDENT user when needed, creates/reuses{" "}
              <span className="font-mono">student_profiles</span>, and creates an ACTIVE{" "}
              <span className="font-mono">student_academic_enrolments</span> row via the finalize
              RPC. Does not insert Placement records.
            </p>
            <Button type="submit" disabled={pending}>
              {pending ? "Handing over…" : "Hand over to Academics"}
            </Button>
          </form>
        ) : null}

        {showRetry ? (
          <form action={action} className="space-y-3 rounded border border-amber-700/40 bg-amber-50 p-3">
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="confirmationId" value={confirmationId!} />
            <input type="hidden" name="retry" value="true" />
            <p className="text-sm font-semibold text-amber-950">Retry handover</p>
            <p className="text-xs text-amber-950/80">
              Resume from the existing User when present. This will not invite a second Auth
              account for the same email. Do not delete the User manually.
            </p>
            <Button type="submit" disabled={pending}>
              {pending ? "Retrying…" : "Retry Handover"}
            </Button>
          </form>
        ) : null}

        {showReview ? (
          <form action={reviewAction} className="space-y-3 rounded border border-amber-700/40 bg-amber-50 p-3">
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="confirmationId" value={confirmationId!} />
            <p className="text-sm font-semibold text-amber-950">Resolve identity review</p>
            <p className="text-xs text-amber-950/80">
              Fix the duplicate or conflicting account first (for example correct the applicant
              email or deactivate the wrong user). Then record what you changed. Identity is
              re-checked with the standard rules; accounts are never linked manually here.
            </p>
            <label className="block text-sm">
              Review note
              <textarea
                name="reason"
                required
                minLength={5}
                maxLength={500}
                rows={3}
                className="mt-1 w-full rounded border border-[var(--issm-border)] bg-white p-2 text-sm"
              />
            </label>
            <Button type="submit" disabled={reviewPending}>
              {reviewPending ? "Checking…" : "Re-check identity"}
            </Button>
            {reviewResult ? (
              <p className={`text-sm ${reviewResult.ok ? "text-emerald-700" : "text-red-700"}`} role="status">
                {reviewResult.message}
              </p>
            ) : null}
          </form>
        ) : null}

        {result && !result.ok ? (
          <p className="text-sm text-red-700" role="alert">
            {result.message}
          </p>
        ) : null}
        {result?.ok ? (
          <p className="text-sm text-emerald-700" role="status">
            {result.message}
          </p>
        ) : null}

        {events.length > 0 ? (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Handover history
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

        {!readiness.mappingPresent && readiness.confirmationConfirmed ? (
          <Button asChild variant="outline">
            <Link href="/admissions/settings">Configure academic mapping</Link>
          </Button>
        ) : null}
      </div>
    </AdmissionsSectionCard>
  );
}
