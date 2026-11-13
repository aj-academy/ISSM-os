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

function applyDraft(template: string, studentName: string) {
  const name = studentName.trim() || "there";
  return template.replaceAll("{{name}}", name);
}

/**
 * Personal WhatsApp composer for Lead Desk / Lead Profile.
 * Opens the official wa.me click-to-chat link with encoded text.
 * Does not use Meta Cloud API and does not claim SENT / DELIVERED.
 */
export function LeadCommunicationComposerShell({
  open,
  onClose,
  studentName,
  mobile,
  onOpenWhatsApp,
}: {
  open: boolean;
  onClose: () => void;
  studentName: string;
  /** Authorized lead mobile shown to staff (pre-filled recipient). */
  mobile: string;
  /**
   * Called when staff opens WhatsApp from this composer (channel initiation only).
   * Do not treat as delivery confirmation.
   */
  onOpenWhatsApp?: () => void;
}) {
  if (!open) return null;
  return (
    <LeadWhatsAppComposerSession
      key={`${mobile}:${studentName}`}
      onClose={onClose}
      studentName={studentName}
      mobile={mobile}
      onOpenWhatsApp={onOpenWhatsApp}
    />
  );
}

function LeadWhatsAppComposerSession({
  onClose,
  studentName,
  mobile,
  onOpenWhatsApp,
}: {
  onClose: () => void;
  studentName: string;
  mobile: string;
  onOpenWhatsApp?: () => void;
}) {
  const draftId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [recipient, setRecipient] = useState(() => formatWhatsAppRecipientDisplay(mobile));
  const [body, setBody] = useState("");
  const [draftKey, setDraftKey] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileHint, setFileHint] = useState<string | null>(null);
  const shareSupported =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const href = whatsappHref(recipient, body);
  const recipientValid = Boolean(href);

  function applySelectedDraft(value: string) {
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

  function openWhatsApp() {
    if (!href) return;
    onOpenWhatsApp?.();
    window.open(href, "_blank", "noopener,noreferrer");
  }

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title="WhatsApp message"
      description={`Personal chat for ${studentName}. Opens WhatsApp on this device — not Cloud API send.`}
      size="md"
      footer={
        <>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={!recipientValid} onClick={openWhatsApp}>
            Open WhatsApp
          </Button>
        </>
      }
    >
      <div className="space-y-3">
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
            onChange={(event) => setRecipient(event.target.value)}
            inputMode="tel"
            autoComplete="tel"
          />
        </AdmissionsField>

        <AdmissionsField id={`${draftId}-draft`} label="Optional text draft">
          <select
            id={`${draftId}-draft`}
            className={admissionsControlClassName}
            value={draftKey}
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
            value={body}
            onChange={(event) => setBody(event.target.value)}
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
      </div>
    </AdmissionsModal>
  );
}
