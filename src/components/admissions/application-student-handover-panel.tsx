"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  handoverConfirmedAdmissionAction,
  type AdmissionsStudentHandoverActionResult,
} from "@/server/actions/admissions-student-handover";
import {
  ADMISSION_IDENTITY_RESOLUTION_STATUS_LABELS,
  ADMISSION_STUDENT_HANDOVER_STATUS_LABELS,
  type AdmissionApplicationHandoverPanel,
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

  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsStudentHandoverActionResult | null, formData: FormData) => {
      const next = await handoverConfirmedAdmissionAction(formData);
      if (next.ok) router.refresh();
      return next;
    },
    null,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Student handover</CardTitle>
        <CardDescription>
          Create or link the canonical user and student profile, then enrol into Academics.
          Placement records are not created here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded border border-[var(--issm-border)] p-3 text-sm">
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

        {handover ? (
          <div className="rounded border border-[var(--issm-border)] p-3 text-sm">
            <p className="font-semibold">
              Handover {ADMISSION_STUDENT_HANDOVER_STATUS_LABELS[handover.status]}
            </p>
            {handover.student_profile_id ? (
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
            {handover.failure_reason ? (
              <p className="mt-2 text-sm text-red-700">
                {handover.failure_code ? `${handover.failure_code}: ` : ""}
                {handover.failure_reason}
              </p>
            ) : null}
          </div>
        ) : null}

        {canManage && confirmationId && readiness.canExecute ? (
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
      </CardContent>
    </Card>
  );
}
