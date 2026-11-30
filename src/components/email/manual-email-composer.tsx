"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { AdmissionsField, AdmissionsModal } from "@/components/admissions/ui";
import {
  discardManualEmailDraftAction,
  queueManualCustomEmailAction,
  saveManualEmailDraftAction,
  type ManualEmailComposerActionResult,
} from "@/server/actions/manual-email-composer";

function newRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `req${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

type ComposerSessionProps = {
  moduleCode: "ADMISSIONS" | "ACADEMICS" | "PLACEMENTS";
  recordLabel: string;
  suggestedTo: string;
  leadId: string | null;
  applicationId: string | null;
  studentUserId: string | null;
  employerId: string | null;
  canWriteCustom: boolean;
  onClose: () => void;
};

/**
 * Reusable freeform email composer for Admissions / Academics / Placements.
 * Explicit Send only — never auto-sends. From identity is server/provider configured.
 */
export function ManualEmailComposer({
  open,
  onClose,
  moduleCode = "ADMISSIONS",
  recordLabel,
  suggestedTo = "",
  leadId = null,
  applicationId = null,
  studentUserId = null,
  employerId = null,
  canWriteCustom,
}: {
  open: boolean;
  onClose: () => void;
  moduleCode?: "ADMISSIONS" | "ACADEMICS" | "PLACEMENTS";
  recordLabel: string;
  suggestedTo?: string | null;
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
  canWriteCustom: boolean;
}) {
  if (!open) return null;
  return (
    <ManualEmailComposerSession
      key={`${moduleCode}:${leadId ?? ""}:${applicationId ?? ""}:${studentUserId ?? ""}:${employerId ?? ""}:${suggestedTo ?? ""}`}
      moduleCode={moduleCode}
      recordLabel={recordLabel}
      suggestedTo={suggestedTo ?? ""}
      leadId={leadId}
      applicationId={applicationId}
      studentUserId={studentUserId}
      employerId={employerId}
      canWriteCustom={canWriteCustom}
      onClose={onClose}
    />
  );
}

function ManualEmailComposerSession({
  moduleCode,
  recordLabel,
  suggestedTo,
  leadId,
  applicationId,
  studentUserId,
  employerId,
  canWriteCustom,
  onClose,
}: ComposerSessionProps) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const formId = useId();
  const [to, setTo] = useState(suggestedTo);
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [useHtml, setUseHtml] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ManualEmailComposerActionResult | null>(null);
  const [requestId] = useState(newRequestId);
  const canQueueSend =
    moduleCode === "ADMISSIONS"
      ? Boolean(leadId || applicationId)
      : Boolean(studentUserId || employerId);

  if (!canWriteCustom) {
    return (
      <AdmissionsModal
        open
        onClose={onClose}
        title="Custom email"
        description="Custom compose is not enabled for your role."
      >
        <p className="text-sm text-[var(--issm-muted)]">
          Ask an Admissions Lead Ops manager for the write_custom communication grant.
        </p>
        <div className="mt-4 flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </AdmissionsModal>
    );
  }

  async function onSaveDraft() {
    if (pending) return;
    if (!to.trim() || !subject.trim()) {
      setResult({ ok: false, message: "Enter a recipient and subject before saving a draft." });
      return;
    }
    const accepted = await ask("SAVE", { title: "Save this draft?", confirmLabel: "Save" });
    if (!accepted) return;
    setPending(true);
    setResult(null);
    try {
      const next = await saveManualEmailDraftAction({
        draftId,
        moduleCode,
        leadId,
        applicationId,
        studentUserId,
        employerId,
        to,
        cc,
        bcc,
        subject,
        bodyText,
        bodyHtml: useHtml ? bodyHtml : null,
      });
      setResult(next);
      report(next, { success: "Draft saved.", error: "Unable to save this draft. Please try again." });
      if (next.ok && next.draftId) setDraftId(next.draftId);
    } finally {
      setPending(false);
    }
  }

  async function onDiscard() {
    if (!draftId) {
      onClose();
      return;
    }
    if (pending) return;
    const accepted = await ask("DELETE", {
      title: "Discard this draft?",
      message: "Are you sure you want to delete this record?",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!accepted) return;
    setPending(true);
    try {
      const next = await discardManualEmailDraftAction(draftId, moduleCode);
      setResult(next);
      report(next, { success: "Draft discarded.", error: "Unable to discard this draft. Please try again." });
      if (next.ok) {
        setDraftId(null);
        onClose();
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setResult(null);
    try {
      const next = await queueManualCustomEmailAction({
        moduleCode,
        leadId,
        applicationId,
        studentUserId,
        employerId,
        to,
        cc,
        bcc,
        subject,
        bodyText,
        bodyHtml: useHtml ? bodyHtml : null,
        draftId,
        clientRequestId: requestId,
        messageClass: "TRANSACTIONAL",
      });
      setResult(next);
      report(next, { success: "Email queued.", error: "Unable to send this email. Please try again." });
      if (next.ok) {
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title="Compose email"
      description={`Custom message for ${recordLabel}. Send is explicit — nothing is sent until you confirm.`}
      size="lg"
    >
      <form data-issm-confirm="save" id={formId} className="space-y-3" onSubmit={onSubmit}>
        <AdmissionsField label="To" id={`${formId}-to`}>
          <input
            id={`${formId}-to`}
            className="w-full rounded-md border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            placeholder="name@example.com"
            autoComplete="off"
            required
          />
        </AdmissionsField>
        <AdmissionsField label="CC" id={`${formId}-cc`}>
          <input
            id={`${formId}-cc`}
            className="w-full rounded-md border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
            value={cc}
            onChange={(event) => setCc(event.target.value)}
            placeholder="Optional, comma-separated"
            autoComplete="off"
          />
        </AdmissionsField>
        <AdmissionsField label="BCC" id={`${formId}-bcc`}>
          <input
            id={`${formId}-bcc`}
            className="w-full rounded-md border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
            value={bcc}
            onChange={(event) => setBcc(event.target.value)}
            placeholder="Optional, comma-separated"
            autoComplete="off"
          />
        </AdmissionsField>
        <AdmissionsField label="Subject" id={`${formId}-subject`}>
          <input
            id={`${formId}-subject`}
            className="w-full rounded-md border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            maxLength={200}
            required
          />
        </AdmissionsField>
        <AdmissionsField label="Message" id={`${formId}-body`}>
          <textarea
            id={`${formId}-body`}
            className="min-h-36 w-full rounded-md border border-[var(--issm-border)] bg-white px-3 py-2 text-sm"
            value={bodyText}
            onChange={(event) => setBodyText(event.target.value)}
            required
          />
        </AdmissionsField>
        <label className="flex items-center gap-2 text-sm text-[var(--issm-muted)]">
          <input
            type="checkbox"
            checked={useHtml}
            onChange={(event) => setUseHtml(event.target.checked)}
          />
          Add HTML body (sanitized; plain text remains the fallback)
        </label>
        {useHtml ? (
          <AdmissionsField label="HTML body" id={`${formId}-html`}>
            <textarea
              id={`${formId}-html`}
              className="min-h-28 w-full rounded-md border border-[var(--issm-border)] bg-white px-3 py-2 font-mono text-xs"
              value={bodyHtml}
              onChange={(event) => setBodyHtml(event.target.value)}
            />
          </AdmissionsField>
        ) : null}
        <p className="text-xs text-[var(--issm-muted)]">
          Attachments: disabled for release until verified malware scan/quarantine is online
          (ISSM_EMAIL_ATTACHMENTS_ENABLED). Sender identity is the institution/provider From
          address — spoofing is not allowed.
          {!canQueueSend
            ? moduleCode === "ADMISSIONS"
              ? " Queueing Send requires a linked Admissions lead or application record."
              : " Queueing Send requires a linked student or employer record for this module."
            : null}
        </p>
        {result ? (
          <p
            className={`text-sm ${result.ok ? "text-emerald-700" : "text-red-700"}`}
            role="status"
          >
            {result.message}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="outline" disabled={pending} onClick={onDiscard}>
            {draftId ? "Discard draft" : "Cancel"}
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => void onSaveDraft()}>
            Save draft
          </Button>
          <Button
            type="submit"
            disabled={pending || Boolean(result?.ok) || !canQueueSend}
           loading={pending} loadingLabel="Queueing…">
            Send
          </Button>
        </div>
      </form>
    </AdmissionsModal>
  );
}
