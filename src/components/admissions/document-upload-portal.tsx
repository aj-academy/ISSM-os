"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DOCUMENT_PORTAL_STATUS_LABELS,
  type DocumentPortalItem,
  type DocumentPortalItemStatus,
  type DocumentPortalView,
} from "@/lib/admissions/document-upload-portal";
import {
  getDocumentPortalAction,
  uploadPortalDocumentAction,
} from "@/server/actions/admissions-document-portal";

const STATUS_STYLES: Record<DocumentPortalItemStatus, string> = {
  MISSING: "border-amber-300 bg-amber-50 text-amber-900",
  UPLOADED: "border-blue-300 bg-blue-50 text-blue-900",
  UNDER_REVIEW: "border-blue-300 bg-blue-50 text-blue-900",
  VERIFIED: "border-green-300 bg-green-50 text-green-900",
  REJECTED: "border-red-300 bg-red-50 text-red-900",
};

function formatDateTime(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ status }: { status: DocumentPortalItemStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {DOCUMENT_PORTAL_STATUS_LABELS[status]}
    </span>
  );
}

type Feedback = { documentTypeId: string; kind: "error" | "success"; message: string };

function DocumentRow({
  item,
  busy,
  feedback,
  onUpload,
}: {
  item: DocumentPortalItem;
  busy: boolean;
  feedback: Feedback | null;
  onUpload: (documentTypeId: string, file: File) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const inputId = `file-${item.documentTypeId}`;
  const hintId = `hint-${item.documentTypeId}`;
  const accept = item.allowedExtensions.join(",");
  const reupload = item.status === "REJECTED";

  return (
    <li className="rounded-lg border p-4" data-document-type={item.documentTypeId}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold">{item.name}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {item.requirementLevel === "REQUIRED" ? "Required" : "Optional"}
          </p>
        </div>
        <StatusBadge status={item.status} />
      </div>

      {item.uploadedFileName ? (
        <p className="mt-2 break-all text-sm text-muted-foreground">
          Current file: <span className="font-medium text-foreground">{item.uploadedFileName}</span>
          {formatDateTime(item.uploadedAt) ? <> · {formatDateTime(item.uploadedAt)}</> : null}
        </p>
      ) : null}

      {reupload ? (
        <p
          className="mt-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900"
          role="note"
        >
          <strong>Please upload this document again.</strong>
          {item.rejectionReason ? <> Reason: {item.rejectionReason}</> : null}
        </p>
      ) : null}

      {item.canUpload ? (
        <form data-issm-confirm="save"
          className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={async (event) => {
            event.preventDefault();
            const file = inputRef.current?.files?.[0];
            if (!file) return;
            await onUpload(item.documentTypeId, file);
            if (inputRef.current) inputRef.current.value = "";
            setFileName(null);
          }}
        >
          <div className="min-w-0 flex-1">
            <label htmlFor={inputId} className="block text-sm font-medium">
              {reupload ? "Choose a replacement file" : "Choose a file"}
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept={accept}
              required
              disabled={busy}
              aria-describedby={hintId}
              onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
              className="mt-1 block w-full min-w-0 rounded-md border bg-background p-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm"
            />
            <p id={hintId} className="mt-1 text-xs text-muted-foreground">
              {item.allowedExtensions.map((ext) => ext.replace(".", "").toUpperCase()).join(", ")} · up
              to {item.maxFileSizeMb} MB
            </p>
          </div>
          <Button type="submit" disabled={busy || !fileName} className="w-full sm:w-auto">
            {busy ? "Uploading…" : reupload ? "Re-upload" : "Upload"}
          </Button>
        </form>
      ) : null}

      {feedback && feedback.documentTypeId === item.documentTypeId ? (
        <p
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`mt-2 text-sm ${feedback.kind === "error" ? "text-red-700" : "text-green-700"}`}
        >
          {feedback.message}
        </p>
      ) : null}
    </li>
  );
}

export function DocumentUploadPortal({
  token,
  initialView,
}: {
  token: string;
  initialView: DocumentPortalView;
}) {
  const [view, setView] = useState(initialView);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const upload = async (documentTypeId: string, file: File) => {
    setBusyId(documentTypeId);
    setFeedback(null);
    const formData = new FormData();
    formData.set("token", token);
    formData.set("documentTypeId", documentTypeId);
    formData.set("file", file);
    try {
      const response = await uploadPortalDocumentAction(formData);
      if (!response.ok) {
        setFeedback({ documentTypeId, kind: "error", message: response.message });
        return;
      }
      setFeedback({
        documentTypeId,
        kind: "success",
        message: "Uploaded. Our admissions team will review it.",
      });
      if (response.view) {
        setView(response.view);
      } else {
        const refreshed = await getDocumentPortalAction(token);
        if (refreshed.ok) setView(refreshed.view);
      }
    } catch {
      setFeedback({
        documentTypeId,
        kind: "error",
        message: "Upload failed. Check your connection and try again.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const required = view.items.filter((item) => item.requirementLevel === "REQUIRED");
  const optional = view.items.filter((item) => item.requirementLevel === "OPTIONAL");
  const expires = formatDateTime(view.expiresAt);
  const allReceived = view.requiredTotal > 0 && view.requiredReceived === view.requiredTotal;

  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {view.institutionName ?? "ISSM College OS"} · Document upload
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Upload your documents</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Application <strong className="text-foreground">{view.applicationNumber}</strong>
        {expires ? <> · This link expires {expires}</> : null}
      </p>

      <div className="mt-4 rounded-lg border p-4 text-sm" role="status">
        {view.uploadsOpen ? (
          <p>
            <strong>
              {view.requiredReceived} of {view.requiredTotal}
            </strong>{" "}
            required documents received.{" "}
            {allReceived ? "Thank you — nothing further is needed right now." : null}
          </p>
        ) : (
          <p>
            This link is now view-only. If a document needs to be replaced, Admissions will send a new
            link.
          </p>
        )}
        <p className="mt-1 text-muted-foreground">
          Do not share this link: it is personal to you. Files must be PDF, JPG or PNG.
        </p>
      </div>

      {view.items.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No documents are requested at the moment.</p>
      ) : null}

      {required.length > 0 ? (
        <section className="mt-6" aria-labelledby="required-docs">
          <h2 id="required-docs" className="text-lg font-semibold">
            Required documents
          </h2>
          <ul className="mt-3 space-y-3">
            {required.map((item) => (
              <DocumentRow
                key={item.documentTypeId}
                item={item}
                busy={busyId === item.documentTypeId}
                feedback={feedback}
                onUpload={upload}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {optional.length > 0 ? (
        <section className="mt-8" aria-labelledby="optional-docs">
          <h2 id="optional-docs" className="text-lg font-semibold">
            Optional documents
          </h2>
          <ul className="mt-3 space-y-3">
            {optional.map((item) => (
              <DocumentRow
                key={item.documentTypeId}
                item={item}
                busy={busyId === item.documentTypeId}
                feedback={feedback}
                onUpload={upload}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
