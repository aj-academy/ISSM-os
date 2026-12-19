"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useIssmConfirm } from "@/components/feedback/issm-confirm-provider";
import { Button } from "@/components/ui/button";
import {
  AdmissionsEmptyState,
  AdmissionsField,
  AdmissionsSectionCard,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import {
  getSecureDocumentUrlAction,
  markDocumentUnderReviewAction,
  quarantineApplicationDocumentAction,
  rejectApplicationDocumentAction,
  requestApplicationDocumentsAction,
  uploadApplicationDocumentAction,
  verifyApplicationDocumentAction,
  type AdmissionsDocumentsActionResult,
} from "@/server/actions/admissions-documents";
import { getFormAttachmentUrlAction } from "@/server/actions/admissions-application-forms";
import type { AdmissionFormAttachment } from "@/server/services/admissions/application-forms";
import {
  ADMISSION_APPLICATION_DOCUMENT_STATUS_LABELS,
  type AdmissionDocumentChecklistItem,
  type AdmissionDocumentCompleteness,
} from "@/types/admissions";

function statusLabel(item: AdmissionDocumentChecklistItem) {
  if (item.checklist_status === "MISSING") return "Missing";
  if (item.checklist_status === "OPTIONAL_MISSING") return "Optional — not submitted";
  return ADMISSION_APPLICATION_DOCUMENT_STATUS_LABELS[item.checklist_status];
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function ApplicationDocumentsPanel({
  applicationId,
  institutionId,
  items,
  completeness,
  canUpload,
  canVerify,
  canRequestDocuments = false,
  formAttachments = [],
  documentRecoveryEnabled = false,
  onRefresh,
}: {
  applicationId: string;
  institutionId: string;
  items: AdmissionDocumentChecklistItem[];
  completeness: AdmissionDocumentCompleteness;
  canUpload: boolean;
  canVerify: boolean;
  canRequestDocuments?: boolean;
  formAttachments?: AdmissionFormAttachment[];
  /** Server-evaluated Phase 4 quarantine gate. Default off. */
  documentRecoveryEnabled?: boolean;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const refresh = onRefresh ?? (() => router.refresh());
  const { report } = useGuardedMutation();
  const { confirm } = useIssmConfirm();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [quarantiningId, setQuarantiningId] = useState<string | null>(null);
  const [quarantineKey, setQuarantineKey] = useState("");

  const [uploadResult, uploadAction, uploadPending] = useActionState(
    async (_prev: AdmissionsDocumentsActionResult | null, formData: FormData) => {
      const result = await uploadApplicationDocumentAction(formData);
      if (result.ok) {
        setError(null);
        setMessage(result.message);
        refresh();
      } else {
        setMessage(null);
        setError(result.message);
      }
      return result;
    },
    null,
  );
  useActionResultToast(uploadResult);

  function runVerify(formData: FormData, action: (fd: FormData) => Promise<AdmissionsDocumentsActionResult>) {
    startTransition(async () => {
      const result = await action(formData);
      if (result.ok) {
        setError(null);
        setMessage(result.message);
        setRejectingId(null);
        setQuarantiningId(null);
        refresh();
      } else {
        setMessage(null);
        setError(result.message);
      }
      report(result);
    });
  }

  const requestable = items.filter(
    (item) =>
      item.requirement_level === "REQUIRED" &&
      (item.checklist_status === "MISSING" || item.checklist_status === "REJECTED"),
  );

  function runRequestDocuments(formData: FormData) {
    startTransition(async () => {
      const result = await requestApplicationDocumentsAction(formData);
      if (result.ok) {
        setError(null);
        setMessage(result.message);
        refresh();
      } else {
        setMessage(null);
        setError(result.message);
      }
      report(result);
    });
  }

  function openFormAttachment(answerId: string) {
    startTransition(async () => {
      const fd = new FormData();
      fd.set("answerId", answerId);
      const result = await getFormAttachmentUrlAction(fd);
      if (!result.ok || !result.url) {
        setError(result.message);
        report(result);
        return;
      }
      window.open(result.url, "_blank", "noopener,noreferrer");
    });
  }

  async function openSecure(documentId: string) {
    startTransition(async () => {
      const fd = new FormData();
      fd.set("documentId", documentId);
      const result = await getSecureDocumentUrlAction(fd);
      if (!result.ok || !result.url) {
        setError(result.message);
        report(result);
        return;
      }
      window.open(result.url, "_blank", "noopener,noreferrer");
    });
  }

  return (
    <AdmissionsSectionCard
      title="Documents"
      description={
          <>
            {completeness.summary} · {completeness.state.replaceAll("_", " ")}
          </>
        }
    >
      <div className="space-y-4">
        {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
        {error ? (
          <p className="text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        {uploadResult && !uploadResult.ok ? (
          <p className="text-sm text-red-700" role="alert">
            {uploadResult.message}
          </p>
        ) : null}

        {canRequestDocuments && requestable.length > 0 ? (
          <form data-issm-confirm="save"
            className="rounded-lg border border-[var(--issm-line)] px-3 py-3"
            onSubmit={(event) => {
              event.preventDefault();
              runRequestDocuments(new FormData(event.currentTarget));
            }}
          >
            <input type="hidden" name="applicationId" value={applicationId} />
            <p className="m-0 text-sm font-semibold">Request missing documents</p>
            <ul className="mt-2 space-y-1">
              {requestable.map((item) => (
                <li key={`request-${item.document_type_id}`}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="documentTypeId"
                      value={item.document_type_id}
                      defaultChecked
                    />
                    {item.document_type_name}
                    <span className="text-xs text-[var(--issm-muted)]">
                      ({item.checklist_status === "REJECTED" ? "Rejected" : "Missing"})
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <Button type="submit" className="mt-3" disabled={pending}>
              Request Documents
            </Button>
          </form>
        ) : null}

        {items.length === 0 ? (
          <AdmissionsEmptyState
            title="No documents required"
            description="No document checklist configured for this offering."
            className="py-5"
          />
        ) : null}

        <ul className="space-y-4">
          {items.map((item) => {
            const current = item.current_document;
            const accept = item.allowed_mime_types
              .map((mime) => {
                if (mime === "application/pdf") return ".pdf";
                if (mime === "image/jpeg") return ".jpg,.jpeg";
                if (mime === "image/png") return ".png";
                return "";
              })
              .filter(Boolean)
              .join(",");
            const canReplace =
              canUpload &&
              (!current ||
                current.document_status === "REJECTED" ||
                current.document_status === "UPLOADED");
            // Phase 4: only OTHER-category UPLOADED/REJECTED documents may be quarantined when enabled.
            const canQuarantine =
              documentRecoveryEnabled &&
              canUpload &&
              item.document_type_category === "OTHER" &&
              current &&
              (current.document_status === "UPLOADED" || current.document_status === "REJECTED");
            const canStartReview =
              canVerify && current && current.document_status === "UPLOADED";
            const canDecide =
              canVerify &&
              current &&
              (current.document_status === "UPLOADED" ||
                current.document_status === "UNDER_REVIEW");

            return (
              <li
                key={`${item.document_type_id}-${item.requirement_id ?? "adhoc"}`}
                className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-3 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {item.document_type_name}{" "}
                      <span className="font-mono text-xs text-[var(--issm-muted)]">
                        {item.document_type_code}
                      </span>
                    </p>
                    <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                      {item.requirement_level === "REQUIRED"
                        ? "Required"
                        : item.requirement_level === "OPTIONAL"
                          ? "Optional"
                          : "Ad-hoc"}{" "}
                      · {item.document_type_category} · {statusLabel(item)}
                    </p>
                    {item.instructions ? (
                      <p className="mt-1 text-sm text-[var(--issm-muted)]">{item.instructions}</p>
                    ) : null}
                    {current ? (
                      <p className="mt-2 text-sm">
                        Version {current.version} · {current.original_file_name} ·{" "}
                        {formatBytes(current.file_size_bytes)}
                      </p>
                    ) : null}
                    {current?.rejection_reason ? (
                      <p className="mt-2 text-sm text-red-800">
                        Rejection reason: {current.rejection_reason}
                      </p>
                    ) : null}
                    {item.versions.length > 1 ? (
                      <p className="mt-1 text-xs text-[var(--issm-muted)]">
                        {item.versions.length} versions retained
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {current ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pending}
                        onClick={() => openSecure(current.id)}
                      >
                        View / Download
                      </Button>
                    ) : null}
                    {canQuarantine && current ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pending}
                        onClick={() => {
                          if (quarantiningId === current.id) {
                            setQuarantiningId(null);
                            return;
                          }
                          setQuarantineKey(crypto.randomUUID());
                          setQuarantiningId(current.id);
                        }}
                      >
                        Remove (quarantine)
                      </Button>
                    ) : null}
                  </div>
                </div>

                {canQuarantine && current && quarantiningId === current.id ? (
                  <form
                    className="mt-3 space-y-2 rounded-lg border border-[var(--issm-line)] bg-white px-3 py-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      void (async () => {
                        const ok = await confirm({
                          action: "DELETE",
                          title: "Remove document?",
                          message: "Are you sure you want to delete this record?",
                          consequence:
                            "It will be quarantined and only a Global Super Admin can restore it.",
                          confirmLabel: "Remove",
                        });
                        if (!ok) return;
                        runVerify(new FormData(form), quarantineApplicationDocumentAction);
                      })();
                    }}
                  >
                    <input type="hidden" name="applicationId" value={applicationId} />
                    <input type="hidden" name="documentId" value={current.id} />
                    <input type="hidden" name="idempotencyKey" value={quarantineKey} />
                    <AdmissionsField
                      id={`quarantine-reason-${current.id}`}
                      label="Reason for removal"
                      required
                    >
                      <textarea
                        id={`quarantine-reason-${current.id}`}
                        name="reason"
                        required
                        minLength={10}
                        rows={2}
                        className={admissionsTextareaClassName}
                        placeholder="Why is this document being removed? (min. 10 characters)"
                      />
                    </AdmissionsField>
                    <p className="m-0 text-xs text-[var(--issm-muted)]">
                      The file is retained in quarantine and is not permanently deleted.
                    </p>
                    <Button type="submit" variant="outline" disabled={pending}>
                      Confirm removal
                    </Button>
                  </form>
                ) : null}

                {canReplace ? (
                  <form data-issm-confirm="save" action={uploadAction} className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="applicationId" value={applicationId} />
                    <input type="hidden" name="documentTypeId" value={item.document_type_id} />
                    {item.requirement_id ? (
                      <input
                        type="hidden"
                        name="documentRequirementId"
                        value={item.requirement_id}
                      />
                    ) : null}
                    <label className="text-xs font-semibold uppercase">
                      {current ? "Replace / resubmit" : "Upload"}
                      <input
                        type="file"
                        name="file"
                        required
                        accept={accept || ".pdf,.jpg,.jpeg,.png"}
                        className="mt-1 block w-full text-sm"
                      />
                    </label>
                    <Button type="submit" disabled={uploadPending}>
                      {uploadPending ? "Uploading…" : current ? "Upload new version" : "Upload"}
                    </Button>
                  </form>
                ) : null}

                {canDecide ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canStartReview ? (
                      <form data-issm-confirm="save"
                        onSubmit={(event) => {
                          event.preventDefault();
                          runVerify(new FormData(event.currentTarget), markDocumentUnderReviewAction);
                        }}
                      >
                        <input type="hidden" name="institutionId" value={institutionId} />
                        <input type="hidden" name="applicationId" value={applicationId} />
                        <input type="hidden" name="id" value={current.id} />
                        <input type="hidden" name="toStatus" value="UNDER_REVIEW" />
                        <Button type="submit" variant="outline" disabled={pending}>
                          Mark under review
                        </Button>
                      </form>
                    ) : null}
                    <form data-issm-confirm="save"
                      onSubmit={(event) => {
                        event.preventDefault();
                        runVerify(new FormData(event.currentTarget), verifyApplicationDocumentAction);
                      }}
                    >
                      <input type="hidden" name="institutionId" value={institutionId} />
                      <input type="hidden" name="applicationId" value={applicationId} />
                      <input type="hidden" name="id" value={current.id} />
                      <input type="hidden" name="toStatus" value="VERIFIED" />
                      <Button type="submit" disabled={pending}>
                        Verify
                      </Button>
                    </form>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        setRejectingId(rejectingId === current.id ? null : current.id)
                      }
                    >
                      Reject / request resubmission
                    </Button>
                  </div>
                ) : null}

                {rejectingId === current?.id ? (
                  <form data-issm-confirm="save"
                    className="mt-3 space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      runVerify(new FormData(event.currentTarget), rejectApplicationDocumentAction);
                    }}
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="applicationId" value={applicationId} />
                    <input type="hidden" name="id" value={current.id} />
                    <input type="hidden" name="toStatus" value="REJECTED" />
                    <AdmissionsField
                      id={`reason-${current.id}`}
                      label="Rejection reason"
                      required
                    >
                      <textarea
                        id={`reason-${current.id}`}
                        name="reason"
                        required
                        minLength={3}
                        rows={3}
                        className={admissionsTextareaClassName}
                        placeholder="Explain what must be corrected for resubmission."
                      />
                    </AdmissionsField>
                    <Button type="submit" disabled={pending}>
                      Confirm rejection
                    </Button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>

        {formAttachments.length > 0 ? (
          <div className="rounded-lg border border-[var(--issm-line)] px-3 py-3">
            <p className="m-0 text-sm font-semibold">Uploaded with the application form</p>
            <ul className="mt-2 space-y-2">
              {formAttachments.map((attachment) => (
                <li
                  key={attachment.answerId}
                  className="flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <span>
                    {attachment.questionLabel} · {attachment.fileName} ·{" "}
                    {formatBytes(attachment.fileSizeBytes)}
                    {attachment.applicationDocumentId ? " · linked to checklist" : " · form attachment"}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => openFormAttachment(attachment.answerId)}
                  >
                    View / Download
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </AdmissionsSectionCard>
  );
}
