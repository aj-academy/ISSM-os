"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsField, AdmissionsModal } from "@/components/admissions/ui";
import {
  listStudentRecordEmailTemplatesAction,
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

function maskEmail(email: string) {
  const value = email.trim();
  const at = value.indexOf("@");
  if (at <= 1) return "On record";
  return `${value.slice(0, 1)}***${value.slice(at)}`;
}

function newRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return `req${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * In-context individual student email composer.
 * Recipient is never editable — the server resolves it from the lead/application.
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
}) {
  const router = useRouter();
  const formId = useId();
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [templateId, setTemplateId] = useState("");
  const [mode, setMode] = useState<"SEND_NOW" | "SCHEDULE">("SEND_NOW");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<QueueStudentRecordEmailActionResult | null>(null);
  const [requestId] = useState(newRequestId);

  useEffect(() => {
    if (!open) return;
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
  }, [open, stage]);

  const selected = templates.find((row) => row.id === templateId) ?? null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !confirmed || !templateId) return;
    setPending(true);
    setResult(null);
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
      open={open}
      onClose={onClose}
      title="Email student"
      description="Sends through Admissions communication jobs. Queued does not mean the mailbox received it."
      size="lg"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Close
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending || loading || !templateId || !confirmed || !recipientEmail}
          >
            {pending ? "Submitting…" : mode === "SCHEDULE" ? "Schedule email" : "Send now"}
          </Button>
        </div>
      }
    >
      <form id={formId} className="space-y-3" onSubmit={onSubmit}>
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
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Recipient</dt>
            <dd className="m-0">{recipientEmail ? maskEmail(recipientEmail) : "Missing on record"}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Context</dt>
            <dd className="m-0">{contextLabel}</dd>
          </div>
        </dl>
        <p className="m-0 text-xs text-[var(--issm-muted)]">
          The recipient address is taken from the student record on the server. It cannot be replaced here.
        </p>
        {loadError ? (
          <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">
            {loadError}
          </p>
        ) : null}
        <AdmissionsField id={`${formId}-template`} label="Approved template">
          <select
            id={`${formId}-template`}
            className="min-h-10 w-full rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2 text-sm"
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
              />
              Schedule later
            </label>
            {mode === "SCHEDULE" ? (
              <AdmissionsField id={`${formId}-when`} label="Scheduled date and time (institution timezone)">
                <input
                  id={`${formId}-when`}
                  type="datetime-local"
                  required
                  className="min-h-10 w-full rounded-md border border-[var(--issm-line)] px-2 text-sm"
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
          <span>I confirm this message should be queued for the student on this record.</span>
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
