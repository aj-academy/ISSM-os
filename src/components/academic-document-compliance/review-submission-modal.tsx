"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { VersionHistory } from "@/components/academic-document-compliance/version-history";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import {
  getAcademicDocumentSubmissionDownloadUrlAction,
  listAcademicDocumentVersionHistoryAction,
  transitionAcademicDocumentSubmissionAction,
} from "@/server/actions/academic-document-compliance";
import {
  ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS,
  type AcademicComplianceQueueRow,
  type AcademicComplianceSubmissionStatus,
  type AcademicDocumentReviewEvent,
  type AcademicDocumentSubmission,
} from "@/types/academic-document-compliance";

const REVIEW_ACTIONS: Array<{
  status: AcademicComplianceSubmissionStatus;
  label: string;
  needsReason: boolean;
}> = [
  { status: "UNDER_REVIEW", label: "Mark under review", needsReason: false },
  { status: "VERIFIED", label: "Verify", needsReason: false },
  { status: "REJECTED", label: "Reject", needsReason: true },
  { status: "CORRECTION_REQUIRED", label: "Request correction", needsReason: true },
];

export function ReviewSubmissionModal({
  row,
  onClose,
}: {
  row: AcademicComplianceQueueRow;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const { ask } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [versions, setVersions] = useState<AcademicDocumentSubmission[]>([]);
  const [events, setEvents] = useState<AcademicDocumentReviewEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [historyPending, setHistoryPending] = useState(true);

  useEffect(() => {
    let active = true;
    void listAcademicDocumentVersionHistoryAction({
      submissionId: row.submissionId,
    })
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          setLoadError(result.message);
          setHistoryPending(false);
          return;
        }
        setVersions(result.versions);
        setEvents(result.events);
        setHistoryPending(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadError("Version history could not be loaded.");
        setHistoryPending(false);
      });
    return () => {
      active = false;
    };
  }, [row.submissionId]);

  const current = versions.find((version) => version.id === row.submissionId) ?? versions[0];
  const expectedVersion = current?.version ?? row.version;

  async function runTransition(toStatus: AcademicComplianceSubmissionStatus, needsReason: boolean) {
    if (needsReason && !reason.trim()) {
      toast.error("A reason is required.");
      return;
    }
    const label = REVIEW_ACTIONS.find((item) => item.status === toStatus)?.label ?? "Update";
    const accepted = await ask("UPDATE", {
      title: `${label}?`,
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    startTransition(async () => {
      const result = await transitionAcademicDocumentSubmissionAction({
        submissionId: row.submissionId,
        toStatus,
        reason: reason.trim() || null,
        expectedVersion,
      });
      if (result.ok) {
        toast.success(`Submission marked as ${ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[toStatus]}.`);
        onClose();
        router.refresh();
      } else {
        toast.error(academicFeedbackMessage(result.message, "Unable to update submission."));
      }
    });
  }

  return (
    <AcademicsLargeModal
      title={`Review · ${row.requirementTitle}`}
      subtitle={`${row.studentName}${row.registerNumber ? ` (${row.registerNumber})` : ""} · Version ${row.version}`}
      onClose={onClose}
      footer={
        <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
          Close
        </Button>
      }
    >
      <div className="space-y-4 text-[13px]">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-[var(--issm-muted)]">Status</dt>
            <dd>{ACADEMIC_COMPLIANCE_SUBMISSION_STATUS_LABELS[row.status]}</dd>
          </div>
          <div>
            <dt className="text-[var(--issm-muted)]">File</dt>
            <dd>{row.originalFileName}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="compact"
            variant="outline"
            disabled={pending}
            onClick={() => {
              startTransition(async () => {
                const result = await getAcademicDocumentSubmissionDownloadUrlAction(row.submissionId);
                if (result.ok && result.url) {
                  window.open(result.url, "_blank", "noopener,noreferrer");
                } else {
                  toast.error(academicFeedbackMessage(result.message, "Download unavailable."));
                }
              });
            }}
          >
            Download / preview
          </Button>
        </div>

        <label className="grid gap-1">
          <span>Review reason (required for reject / correction)</span>
          <textarea
            className="min-h-[80px] rounded border px-2 py-1"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={2000}
          />
        </label>

        <div className="flex flex-wrap gap-2">
          {REVIEW_ACTIONS.filter((action) => action.status !== row.status).map((action) => (
            <Button
              key={action.status}
              type="button"
              size="compact"
              variant={action.needsReason ? "outline" : "default"}
              disabled={pending}
              onClick={() => runTransition(action.status, action.needsReason)}
            >
              {action.label}
            </Button>
          ))}
        </div>

        {loadError ? (
          <p className="text-destructive">{loadError}</p>
        ) : (
          <VersionHistory
            versions={versions}
            events={events}
            pending={historyPending || pending}
            onDownload={(submissionId) => {
              startTransition(async () => {
                const result = await getAcademicDocumentSubmissionDownloadUrlAction(submissionId);
                if (result.ok && result.url) {
                  window.open(result.url, "_blank", "noopener,noreferrer");
                }
              });
            }}
          />
        )}
      </div>
    </AcademicsLargeModal>
  );
}
