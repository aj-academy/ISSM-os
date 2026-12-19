"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { uploadAcademicDocumentSubmissionAction } from "@/server/actions/academic-document-compliance";
import {
  ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
  type AcademicComplianceChecklistItem,
} from "@/types/academic-document-compliance";

export function UploadSubmissionModal({
  item,
  onClose,
}: {
  item: AcademicComplianceChecklistItem;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <AcademicsLargeModal
      title={`Upload · ${item.title}`}
      subtitle={`Max ${Math.min(
        ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
        Math.floor(item.maxFileSizeBytes / (1024 * 1024)) || ACADEMIC_DOCUMENTS_MAX_FILE_SIZE_MB,
      )} MB · PDF / JPEG / PNG`}
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" size="compact" form="compliance-upload-form" disabled={pending} loading={pending} loadingLabel="Uploading…">
            Upload
          </Button>
        </>
      }
    >
      <form data-issm-confirm="save"
        id="compliance-upload-form"
        className="space-y-3 text-[13px]"
        onSubmit={(event) => {
          event.preventDefault();
          const formData = new FormData(event.currentTarget);
          startTransition(async () => {
            setMessage(null);
            const result = await uploadAcademicDocumentSubmissionAction(formData);
            if (result.ok) {
              toast.success("Document submitted successfully.");
              onClose();
              router.refresh();
            } else {
              const lower = (result.message ?? "").toLowerCase();
              const msg =
                lower.includes("type") || lower.includes("unsupported")
                  ? "Unsupported file type."
                  : lower.includes("size") || lower.includes("large") || lower.includes("exceed")
                    ? "File exceeds the allowed size."
                    : academicFeedbackMessage(result.message, "Upload failed. Please try again.");
              setMessage(msg);
              toast.error(msg);
            }
          });
        }}
      >
        <input type="hidden" name="requirementId" value={item.requirementId} />
        {item.description ? (
          <p className="text-[var(--issm-muted)]">{item.description}</p>
        ) : null}
        {item.reviewReason ? (
          <p className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
            Previous review note: {item.reviewReason}
          </p>
        ) : null}
        <label className="grid gap-1">
          <span>File</span>
          <input
            name="file"
            type="file"
            required
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          />
        </label>
        {message ? (
          <p role="status" className="text-[13px] text-destructive">
            {message}
          </p>
        ) : null}
      </form>
    </AcademicsLargeModal>
  );
}
