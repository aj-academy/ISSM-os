"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { AdmissionsModal } from "@/components/admissions/ui";
import {
  AdmissionsField,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui/field";
import {
  formatWhatsAppRecipientDisplay,
  whatsappHref,
} from "@/lib/admissions/lead-contact-hrefs";

const WHATSAPP_DRAFTS = [
  {
    id: "follow-up",
    label: "Admission follow-up",
    text: "Hello {{name}}, this is a follow-up from Admissions regarding your enquiry. Please reply when convenient.",
  },
  {
    id: "payment",
    label: "Payment reminder",
    text: "Hello {{name}}, a friendly reminder from Admissions about the pending payment for your admission process. Reply here if you need help.",
  },
  {
    id: "documents",
    label: "Documents pending",
    text: "Hello {{name}}, Admissions still needs a few documents to continue your application. Please share them on WhatsApp or through the admissions portal.",
  },
] as const;

export type WhatsAppComposerActionPayload = {
  recipient: string;
  messageBody: string;
  clientRequestId: string;
};

export type WhatsAppComposerActionResult =
  | { ok: true }
  | { ok: false; message: string }
  | void;

function applyDraft(template: string, studentName: string) {
  const name = studentName.trim() || "there";
  return template.replaceAll("{{name}}", name);
}

function createComposerRequestId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Personal WhatsApp composer for Lead Desk / Lead Profile.
 * Opens the official wa.me click-to-chat link with encoded text.
 * Does not use Meta Cloud API and does not claim provider SENT / DELIVERED.
 */
export function LeadCommunicationComposerShell({
  open,
  onClose,
  studentName,
  mobile,
  onOpenWhatsApp,
  onSaveDraft,
  onConfirmSent,
}: {
  open: boolean;
  onClose: () => void;
  studentName: string;
  /** Authorized lead mobile shown to staff (pre-filled recipient). */
  mobile: string;
  /**
   * Called when staff opens WhatsApp from this composer (persists composed message + channel open).
   * Return `{ ok: false, message }` to block opening and display an error.
   */
  onOpenWhatsApp?: (
    payload: WhatsAppComposerActionPayload,
  ) => Promise<WhatsAppComposerActionResult> | WhatsAppComposerActionResult;
  /** Optional: persist composed draft without opening WhatsApp yet. */
  onSaveDraft?: (
    payload: WhatsAppComposerActionPayload,
  ) => Promise<WhatsAppComposerActionResult> | WhatsAppComposerActionResult;
  /** Optional: allow staff to manually confirm they sent the message in external WhatsApp. */
  onConfirmSent?: (
    payload: WhatsAppComposerActionPayload,
  ) => Promise<WhatsAppComposerActionResult> | WhatsAppComposerActionResult;
}) {
  if (!open) return null;
  return (
    <LeadWhatsAppComposerSession
      key={`${mobile}:${studentName}`}
      onClose={onClose}
      studentName={studentName}
      mobile={mobile}
      onOpenWhatsApp={onOpenWhatsApp}
      onSaveDraft={onSaveDraft}
      onConfirmSent={onConfirmSent}
    />
  );
}

function LeadWhatsAppComposerSession({
  onClose,
  studentName,
  mobile,
  onOpenWhatsApp,
  onSaveDraft,
  onConfirmSent,
}: {
  onClose: () => void;
  studentName: string;
  mobile: string;
  onOpenWhatsApp?: (
    payload: WhatsAppComposerActionPayload,
  ) => Promise<WhatsAppComposerActionResult> | WhatsAppComposerActionResult;
  onSaveDraft?: (
    payload: WhatsAppComposerActionPayload,
  ) => Promise<WhatsAppComposerActionResult> | WhatsAppComposerActionResult;
  onConfirmSent?: (
    payload: WhatsAppComposerActionPayload,
  ) => Promise<WhatsAppComposerActionResult> | WhatsAppComposerActionResult;
}) {
  const draftId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const openRequestIdRef = useRef<string | null>(null);
  const draftRequestIdRef = useRef<string | null>(null);
  const confirmRequestIdRef = useRef<string | null>(null);
  const [recipient, setRecipient] = useState(() => formatWhatsAppRecipientDisplay(mobile));
  const [body, setBody] = useState("");
  const [draftKey, setDraftKey] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileHint, setFileHint] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<"open" | "draft" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openedState, setOpenedState] = useState<{
    recipient: string;
    messageBody: string;
  } | null>(null);
  const shareSupported =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const href = whatsappHref(recipient, body);
  const recipientValid = Boolean(href);
  const busy = submitting !== null;

  function applySelectedDraft(value: string) {
    openRequestIdRef.current = null;
    draftRequestIdRef.current = null;
    setDraftKey(value);
    const draft = WHATSAPP_DRAFTS.find((row) => row.id === value);
    if (!draft) return;
    setBody(applyDraft(draft.text, studentName));
  }

  function onFileChange(next: File | null) {
    setFile(next);
    setFileHint(
      next
        ? "WhatsApp click-to-chat cannot attach files. Download a copy or use Share, then attach manually in WhatsApp."
        : null,
    );
  }

  function downloadSelectedFile() {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.name;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  async function shareSelectedFile() {
    if (!file || typeof navigator === "undefined" || typeof navigator.share !== "function") {
      setFileHint("Native sharing is not available on this device. Download the file and attach it in WhatsApp.");
      return;
    }
    try {
      const payload: ShareData = { files: [file], title: file.name };
      if (navigator.canShare && !navigator.canShare(payload)) {
        setFileHint("This file type cannot be shared from the browser. Download it and attach it in WhatsApp.");
        return;
      }
      await navigator.share(payload);
      setFileHint("Share sheet opened. Select WhatsApp yourself — the recipient is not chosen automatically.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFileHint("Sharing was cancelled or unavailable. Download the file and attach it in WhatsApp.");
    }
  }

  async function saveComposedDraft() {
    if (!onSaveDraft || !recipientValid || busy) return;
    if (!body.trim()) {
      setError("Enter a message before saving a composed draft.");
      return;
    }
    setError(null);
    setSubmitting("draft");
    if (!draftRequestIdRef.current) {
      draftRequestIdRef.current = createComposerRequestId("wa-draft");
    }
    try {
      const result = await onSaveDraft({
        recipient: recipient.trim(),
        messageBody: body.trim(),
        clientRequestId: draftRequestIdRef.current,
      });
      if (result && "ok" in result && !result.ok) {
        setError(result.message || "Could not save composed WhatsApp draft.");
        return;
      }
      draftRequestIdRef.current = null;
      onClose();
    } catch {
      setError("Could not save composed WhatsApp draft. Please retry.");
    } finally {
      setSubmitting(null);
    }
  }

  async function openWhatsApp() {
    if (!href || busy) return;
    setError(null);
    setSubmitting("open");
    if (!openRequestIdRef.current) {
      openRequestIdRef.current = createComposerRequestId("wa-open");
    }
    const payload: WhatsAppComposerActionPayload = {
      recipient: recipient.trim(),
      messageBody: body.trim(),
      clientRequestId: openRequestIdRef.current,
    };
    try {
      const result = await onOpenWhatsApp?.(payload);
      if (result && "ok" in result && !result.ok) {
        setError(result.message || "Could not log WhatsApp activity. Please retry.");
        return;
      }
      openRequestIdRef.current = null;
      window.open(href, "_blank", "noopener,noreferrer");
      if (onConfirmSent) {
        confirmRequestIdRef.current = null;
        setOpenedState({ recipient: payload.recipient, messageBody: payload.messageBody });
      }
    } catch {
      setError("Could not log WhatsApp activity. Please retry.");
    } finally {
      setSubmitting(null);
    }
  }

  async function confirmSentManually() {
    if (!onConfirmSent || !openedState || busy) return;
    setError(null);
    setSubmitting("confirm");
    if (!confirmRequestIdRef.current) {
      confirmRequestIdRef.current = createComposerRequestId("wa-sent");
    }
    try {
      const result = await onConfirmSent({
        recipient: openedState.recipient,
        messageBody: openedState.messageBody,
        clientRequestId: confirmRequestIdRef.current,
      });
      if (result && "ok" in result && !result.ok) {
        setError(result.message || "Could not record manual send confirmation. Please retry.");
        return;
      }
      confirmRequestIdRef.current = null;
      onClose();
    } catch {
      setError("Could not record manual send confirmation. Please retry.");
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title="WhatsApp message"
      description={`Personal chat for ${studentName}. Opens WhatsApp on this device. This is not an institutional WhatsApp send.`}
      size="md"
      footer={
        openedState && onConfirmSent ? (
          <>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              Not sent / Close
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              loading={submitting === "confirm"}
              onClick={() => void confirmSentManually()}
            >
              Mark as Sent (Manually Confirmed)
            </Button>
          </>
        ) : (
          <>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            {onSaveDraft ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!recipientValid || !body.trim() || busy}
                loading={submitting === "draft"}
                onClick={() => void saveComposedDraft()}
              >
                Save draft
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              disabled={!recipientValid || busy}
              loading={submitting === "open"}
              onClick={() => void openWhatsApp()}
            >
              Open WhatsApp
            </Button>
          </>
        )
      }
    >
      <div className="space-y-3">
        {openedState && onConfirmSent ? (
          <div className="rounded-[2px] border border-[var(--issm-green-border,#bbf7d0)] bg-green-50/70 p-3 text-xs text-[var(--issm-ink)]">
            <p className="m-0 font-semibold">WhatsApp opened in a new tab.</p>
            <p className="m-0 mt-1 text-[var(--issm-muted)]">
              External WhatsApp cannot automatically confirm delivery or edits made outside the CRM.
              Click <strong>Mark as Sent (Manually Confirmed)</strong> only after you send the message in WhatsApp.
            </p>
          </div>
        ) : null}

        <AdmissionsField
          id={`${draftId}-to`}
          label="To (WhatsApp number)"
          help="Indian 10-digit numbers default to +91. Correct country code if needed."
          error={recipient.trim() && !recipientValid ? "Enter a valid WhatsApp number" : undefined}
        >
          <input
            id={`${draftId}-to`}
            className={admissionsControlClassName}
            value={recipient}
            disabled={Boolean(openedState) || busy}
            onChange={(event) => {
              openRequestIdRef.current = null;
              draftRequestIdRef.current = null;
              setRecipient(event.target.value);
            }}
            inputMode="tel"
            autoComplete="tel"
          />
        </AdmissionsField>

        <AdmissionsField id={`${draftId}-draft`} label="Optional text draft">
          <select
            id={`${draftId}-draft`}
            className={admissionsControlClassName}
            value={draftKey}
            disabled={Boolean(openedState) || busy}
            onChange={(event) => applySelectedDraft(event.target.value)}
          >
            <option value="">Start from blank</option>
            {WHATSAPP_DRAFTS.map((draft) => (
              <option key={draft.id} value={draft.id}>
                {draft.label}
              </option>
            ))}
          </select>
        </AdmissionsField>

        <AdmissionsField id={`${draftId}-body`} label="Message">
          <textarea
            id={`${draftId}-body`}
            className={admissionsTextareaClassName}
            rows={6}
            maxLength={2000}
            value={body}
            disabled={Boolean(openedState) || busy}
            onChange={(event) => {
              openRequestIdRef.current = null;
              draftRequestIdRef.current = null;
              setBody(event.target.value);
            }}
            placeholder="Type the message staff will open in WhatsApp"
          />
        </AdmissionsField>

        <AdmissionsField id={`${draftId}-file`} label="File (manual attach in WhatsApp)">
          <input
            ref={fileInputRef}
            id={`${draftId}-file`}
            type="file"
            className="block w-full max-w-full text-[13px] text-[var(--issm-muted)]"
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
          />
          {file ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <p className="m-0 w-full text-xs text-[var(--issm-ink)]">{file.name}</p>
              <Button type="button" size="sm" variant="outline" onClick={downloadSelectedFile}>
                Download copy
              </Button>
              {shareSupported ? (
                <Button type="button" size="sm" variant="outline" onClick={() => void shareSelectedFile()}>
                  Share file…
                </Button>
              ) : null}
            </div>
          ) : null}
          {fileHint ? (
            <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]" role="status">
              {fileHint}
            </p>
          ) : (
            <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">
              Files are not sent through wa.me. Download or share the file, then attach it yourself in WhatsApp.
            </p>
          )}
        </AdmissionsField>

        {error ? (
          <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </AdmissionsModal>
  );
}
