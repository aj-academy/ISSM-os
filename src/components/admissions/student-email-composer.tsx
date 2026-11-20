"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsField,
  AdmissionsModal,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import {
  MANUAL_EMAIL_ATTACHMENT_MAX_COUNT,
  MANUAL_EMAIL_ALLOWED_ATTACHMENT_TYPES,
} from "@/lib/email/manual-composer-policy";
import {
  listStudentRecordEmailTemplatesAction,
  queueManualStudentRecordEmailAction,
  queueStudentRecordEmailAction,
  type QueueStudentRecordEmailActionResult,
} from "@/server/actions/admissions-communications";

export type StudentEmailComposerStage =
  | "LEAD"
  | "APPLICATION"
  | "MET"
  | "INTERVIEW"
  | "OFFER"
  | "ADMISSION";

type TemplateOption = {
  id: string;
  code: string | null;
  name: string;
  subject: string;
  bodyPreview: string;
  restricted: boolean;
};

function newRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `req${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * In-context student email composer.
 * Template mode uses approved templates. Compose mode is freeform (write_custom).
 */
export function StudentEmailComposer({
  open,
  onClose,
  stage,
  studentName,
  stageLabel,
  recipientEmail,
  contextLabel,
  leadId,
  applicationId,
  canSchedule,
  canWriteCustom = false,
  institutionSenderLabel = "Institution admissions sender",
}: {
  open: boolean;
  onClose: () => void;
  stage: StudentEmailComposerStage;
  studentName: string;
  stageLabel: string;
  recipientEmail: string | null;
  contextLabel: string;
  leadId?: string | null;
  applicationId?: string | null;
  canSchedule: boolean;
  canWriteCustom?: boolean;
  /** Authorized From identity shown to staff (server-configured). */
  institutionSenderLabel?: string;
}) {
  if (!open) return null;
  return (
    <StudentEmailComposerSession
      key={`${stage}:${leadId ?? ""}:${applicationId ?? ""}:${recipientEmail ?? ""}`}
      onClose={onClose}
      stage={stage}
      studentName={studentName}
      stageLabel={stageLabel}
      recipientEmail={recipientEmail}
      contextLabel={contextLabel}
      leadId={leadId}
      applicationId={applicationId}
      canSchedule={canSchedule}
      canWriteCustom={canWriteCustom}
      institutionSenderLabel={institutionSenderLabel}
    />
  );
}

function StudentEmailComposerSession({
  onClose,
  stage,
  studentName,
  stageLabel,
  recipientEmail,
  contextLabel,
  leadId,
  applicationId,
  canSchedule,
  canWriteCustom,
  institutionSenderLabel,
}: {
  onClose: () => void;
  stage: StudentEmailComposerStage;
  studentName: string;
  stageLabel: string;
  recipientEmail: string | null;
  contextLabel: string;
  leadId?: string | null;
  applicationId?: string | null;
  canSchedule: boolean;
  canWriteCustom: boolean;
  institutionSenderLabel: string;
}) {
  const router = useRouter();
  const formId = useId();
  const [composeMode, setComposeMode] = useState<"TEMPLATE" | "MANUAL">("TEMPLATE");
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [templateId, setTemplateId] = useState("");
  const [to, setTo] = useState(recipientEmail ?? "");
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<"SEND_NOW" | "SCHEDULE">("SEND_NOW");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<QueueStudentRecordEmailActionResult | null>(null);
  const [requestId] = useState(newRequestId);

  useEffect(() => {
    let cancelled = false;
    void listStudentRecordEmailTemplatesAction(stage)
      .then((rows) => {
        if (cancelled) return;
        setTemplates(rows);
        setTemplateId(rows[0]?.id ?? "");
      })
      .catch(() => {
        if (cancelled) return;
        setTemplates([]);
        setLoadError("Approved templates could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stage]);

  const selected = templates.find((row) => row.id === templateId) ?? null;
  const sendDisabled =
    pending ||
    loading ||
    !confirmed ||
    (composeMode === "TEMPLATE"
      ? !templateId || !recipientEmail
      : !canWriteCustom || !to.trim() || !subject.trim() || !bodyText.trim());

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || sendDisabled) return;
    setPending(true);
    setResult(null);

    if (composeMode === "MANUAL") {
      if (!canWriteCustom) {
        setResult({
          ok: false,
          message: "Custom compose is not enabled for your role. Ask Lead Ops for the write_custom grant.",
        });
        setPending(false);
        return;
      }
      const formData = new FormData();
      formData.set("leadId", leadId ?? "");
      formData.set("applicationId", applicationId ?? "");
      formData.set("stage", stage);
      formData.set("to", to);
      formData.set("cc", cc);
      formData.set("bcc", bcc);
      formData.set("subject", subject);
      formData.set("bodyText", bodyText);
      formData.set("clientRequestId", requestId);
      formData.set("mode", mode === "SCHEDULE" ? "SCHEDULE" : "SEND_NOW");
      if (mode === "SCHEDULE") formData.set("scheduledFor", scheduledLocal);
      for (const file of files) formData.append("attachments", file);
      const next = await queueManualStudentRecordEmailAction(formData);
      setResult(next);
      setPending(false);
      if (next.ok) router.refresh();
      return;
    }

    const formData = new FormData();
    formData.set("leadId", leadId ?? "");
    formData.set("applicationId", applicationId ?? "");
    formData.set("stage", stage);
    if (!recipientEmail) {
      setResult({
        ok: false,
        message: "This record has no email address. Add one before sending.",
      });
      setPending(false);
      return;
    }
    if (mode === "SCHEDULE" && !scheduledLocal) {
      setResult({
        ok: false,
        message: "Choose a future date and time in the institution timezone.",
        fieldErrors: { scheduledFor: "Required." },
      });
      setPending(false);
      return;
    }
    formData.set("templateId", templateId);
    formData.set("clientRequestId", requestId);
    formData.set("mode", mode === "SCHEDULE" ? "SCHEDULE" : "SEND_NOW");
    if (mode === "SCHEDULE") {
      formData.set("scheduledFor", scheduledLocal);
    }
    const next = await queueStudentRecordEmailAction(formData);
    setResult(next);
    setPending(false);
    if (next.ok) router.refresh();
  }

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title="Email student"
      description="Sends through Admissions mail queue / SMTP. Queued or provider-accepted is not mailbox proof."
      size="lg"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={sendDisabled}>
            {pending
              ? "Submitting…"
              : mode === "SCHEDULE"
                ? "Schedule email"
                : "Send Email"}
          </Button>
        </div>
      }
    >
      <form data-issm-confirm="save" id={formId} className="space-y-3" onSubmit={onSubmit}>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Student</dt>
            <dd className="m-0 font-semibold">{studentName}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Stage</dt>
            <dd className="m-0">{stageLabel}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Context</dt>
            <dd className="m-0">{contextLabel}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">From</dt>
            <dd className="m-0 break-all">{institutionSenderLabel}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Email compose mode">
          <Button
            type="button"
            size="sm"
            variant={composeMode === "TEMPLATE" ? "default" : "outline"}
            onClick={() => setComposeMode("TEMPLATE")}
            disabled={pending}
          >
            Approved template
          </Button>
          <Button
            type="button"
            size="sm"
            variant={composeMode === "MANUAL" ? "default" : "outline"}
            onClick={() => setComposeMode("MANUAL")}
            disabled={pending || !canWriteCustom}
            title={
              canWriteCustom
                ? "Write a freeform message"
                : "Requires write_custom communication grant"
            }
          >
            Compose email
          </Button>
        </div>

        {composeMode === "MANUAL" && !canWriteCustom ? (
          <p className="m-0 text-sm text-[var(--issm-muted)]" role="status">
            Custom compose needs the write_custom staff communication grant from Lead Ops.
          </p>
        ) : null}

        {composeMode === "TEMPLATE" ? (
          <>
            <p className="m-0 text-xs text-[var(--issm-muted)]">
              Recipient is resolved from the student record on the server.
            </p>
            {loadError ? (
              <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">
                {loadError}
              </p>
            ) : null}
            <AdmissionsField id={`${formId}-template`} label="Approved template">
              <select
                id={`${formId}-template`}
                className={admissionsControlClassName}
                value={templateId}
                disabled={loading || pending}
                onChange={(event) => setTemplateId(event.target.value)}
              >
                {templates.length === 0 ? <option value="">No approved templates</option> : null}
                {templates.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                    {row.restricted ? " (official)" : ""}
                  </option>
                ))}
              </select>
            </AdmissionsField>
            {selected ? (
              <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] p-3 text-sm">
                <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Preview</p>
                <p className="m-0 mt-1 font-medium">{selected.subject || "(No subject)"}</p>
                <p className="m-0 mt-2 whitespace-pre-wrap text-[var(--issm-ink)]">{selected.bodyPreview}</p>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <AdmissionsField id={`${formId}-to`} label="To" required>
              <input
                id={`${formId}-to`}
                className={admissionsControlClassName}
                value={to}
                onChange={(event) => setTo(event.target.value)}
                autoComplete="email"
                inputMode="email"
                disabled={pending}
              />
            </AdmissionsField>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setShowCcBcc((value) => !value)}
              >
                {showCcBcc ? "Hide CC / BCC" : "Add CC / BCC"}
              </Button>
            </div>
            {showCcBcc ? (
              <>
                <AdmissionsField id={`${formId}-cc`} label="CC">
                  <input
                    id={`${formId}-cc`}
                    className={admissionsControlClassName}
                    value={cc}
                    onChange={(event) => setCc(event.target.value)}
                    placeholder="comma-separated addresses"
                    disabled={pending}
                  />
                </AdmissionsField>
                <AdmissionsField id={`${formId}-bcc`} label="BCC">
                  <input
                    id={`${formId}-bcc`}
                    className={admissionsControlClassName}
                    value={bcc}
                    onChange={(event) => setBcc(event.target.value)}
                    placeholder="comma-separated addresses"
                    disabled={pending}
                  />
                </AdmissionsField>
              </>
            ) : null}
            <AdmissionsField id={`${formId}-subject`} label="Subject" required>
              <input
                id={`${formId}-subject`}
                className={admissionsControlClassName}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                disabled={pending}
              />
            </AdmissionsField>
            <AdmissionsField id={`${formId}-body`} label="Message body" required>
              <textarea
                id={`${formId}-body`}
                className={admissionsTextareaClassName}
                rows={8}
                value={bodyText}
                onChange={(event) => setBodyText(event.target.value)}
                placeholder="Payment reminder, admission follow-up, or other staff message"
                disabled={pending}
              />
            </AdmissionsField>
            <AdmissionsField id={`${formId}-files`} label="File attachments">
              <input
                id={`${formId}-files`}
                type="file"
                multiple
                accept={MANUAL_EMAIL_ALLOWED_ATTACHMENT_TYPES.join(",")}
                className="block w-full max-w-full text-[13px] text-[var(--issm-muted)]"
                disabled={pending}
                onChange={(event) => {
                  const next = Array.from(event.target.files ?? []).slice(
                    0,
                    MANUAL_EMAIL_ATTACHMENT_MAX_COUNT,
                  );
                  setFiles(next);
                }}
              />
              {files.length > 0 ? (
                <ul className="m-0 mt-2 list-disc pl-5 text-xs text-[var(--issm-ink)]">
                  {files.map((file) => (
                    <li key={`${file.name}-${file.size}`}>{file.name}</li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                  Up to {MANUAL_EMAIL_ATTACHMENT_MAX_COUNT} files. PDF, images, Word, or plain text.
                  Attachments send immediately (not scheduled).
                </p>
              )}
            </AdmissionsField>
          </>
        )}

        {canSchedule ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">When to send</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${formId}-mode`}
                checked={mode === "SEND_NOW"}
                onChange={() => setMode("SEND_NOW")}
              />
              Send now
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${formId}-mode`}
                checked={mode === "SCHEDULE"}
                onChange={() => setMode("SCHEDULE")}
                disabled={composeMode === "MANUAL" && files.length > 0}
              />
              Schedule later
            </label>
            {mode === "SCHEDULE" ? (
              <AdmissionsField id={`${formId}-when`} label="Scheduled date and time (institution timezone)">
                <input
                  id={`${formId}-when`}
                  type="datetime-local"
                  required
                  className={admissionsControlClassName}
                  value={scheduledLocal}
                  onChange={(event) => setScheduledLocal(event.target.value)}
                />
              </AdmissionsField>
            ) : null}
          </fieldset>
        ) : (
          <p className="m-0 text-xs text-[var(--issm-muted)]">This email will be queued to send now.</p>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          <span>I confirm this message should be queued or sent for the student on this record.</span>
        </label>
        {result ? (
          <p
            className={result.ok ? "m-0 text-sm text-[var(--issm-green)]" : "m-0 text-sm text-[var(--issm-danger)]"}
            role="status"
          >
            {result.message}
          </p>
        ) : null}
      </form>
    </AdmissionsModal>
  );
}
