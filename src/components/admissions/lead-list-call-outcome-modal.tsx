"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsField,
  AdmissionsModal,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { logLeadListCallOutcomeAction } from "@/server/actions/admissions-crm";
import {
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_LEAD_STATUSES,
  ADMISSION_LEAD_TRANSITIONS,
  LEAD_LIST_CALL_OUTCOME_OPTIONS,
  type AdmissionLeadCallOutcome,
  type AdmissionLeadStatus,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

export type LeadPostCallSaved = {
  leadId: string;
  leadStatus?: AdmissionLeadStatus;
  callOutcome?: AdmissionLeadCallOutcome;
};

const POST_CALL_STORAGE_KEY = "issm.leadPostCall.v1";

export const LEAD_CALL_PRIORITIES = ["HOT", "WARM", "COLD"] as const;
export type LeadCallPriority = (typeof LEAD_CALL_PRIORITIES)[number];

export const LEAD_CALL_PRIORITY_LABELS: Record<LeadCallPriority, string> = {
  HOT: "Hot",
  WARM: "Warm",
  COLD: "Cold",
};

export type LeadPostCallPending = {
  leadId: string;
  institutionId: string;
  leadLabel: string;
  leadStatus: AdmissionLeadStatus;
  mobile: string;
  startedAt: number;
};

function createClientRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `call-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function writeLeadPostCallPending(pending: LeadPostCallPending) {
  try {
    sessionStorage.setItem(POST_CALL_STORAGE_KEY, JSON.stringify(pending));
  } catch {
    // Private mode / quota — modal still works via in-memory parent state.
  }
}

export function readLeadPostCallPending(): LeadPostCallPending | null {
  try {
    const raw = sessionStorage.getItem(POST_CALL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LeadPostCallPending;
    if (!parsed?.leadId || !parsed.institutionId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLeadPostCallPending() {
  try {
    sessionStorage.removeItem(POST_CALL_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function statusOptionsFor(current: AdmissionLeadStatus): AdmissionLeadStatus[] {
  const allowed = ADMISSION_LEAD_TRANSITIONS[current] ?? [];
  const set = new Set<AdmissionLeadStatus>([current, ...allowed]);
  return ADMISSION_LEAD_STATUSES.filter((status) => set.has(status) && status !== "CONVERTED");
}

function defaultFollowupDueAtIso() {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
}

/** Single Lead Desk host — opens after returning from the phone dialer. */
export function LeadListPostCallHost({
  onSaved,
}: {
  onSaved?: (result: LeadPostCallSaved) => void;
}) {
  const [pending, setPending] = useState<LeadPostCallPending | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function maybeOpen() {
      if (document.visibilityState !== "visible") return;
      const stored = readLeadPostCallPending();
      if (!stored) return;
      if (Date.now() - stored.startedAt < 700) return;
      setPending(stored);
      setOpen(true);
    }

    // Defer initial sessionStorage check so setState is not synchronous in the effect body.
    const timer = window.setTimeout(maybeOpen, 0);

    document.addEventListener("visibilitychange", maybeOpen);
    window.addEventListener("focus", maybeOpen);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", maybeOpen);
      window.removeEventListener("focus", maybeOpen);
    };
  }, []);

  return (
    <LeadListCallOutcomeModal
      pending={pending}
      open={open}
      onClose={() => {
        setOpen(false);
        clearLeadPostCallPending();
        setPending(null);
      }}
      onSaved={onSaved}
    />
  );
}

export function LeadListCallOutcomeModal({
  pending,
  open,
  onClose,
  onSaved,
}: {
  pending: LeadPostCallPending | null;
  open: boolean;
  onClose: () => void;
  onSaved?: (result: LeadPostCallSaved) => void;
}) {
  if (!open || !pending) return null;

  // Remount form state when a new pending call arrives (avoids setState-in-effect reset).
  return (
    <LeadListCallOutcomeModalForm
      key={`${pending.leadId}:${pending.startedAt}`}
      pending={pending}
      open={open}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function LeadListCallOutcomeModalForm({
  pending,
  open,
  onClose,
  onSaved,
}: {
  pending: LeadPostCallPending;
  open: boolean;
  onClose: () => void;
  onSaved?: (result: LeadPostCallSaved) => void;
}) {
  const formId = useId();
  const { report } = useGuardedMutation();
  const [pendingSave, startSave] = useTransition();
  const [outcome, setOutcome] = useState<AdmissionLeadCallOutcome | "">("");
  const [notes, setNotes] = useState("");
  const [leadStatus, setLeadStatus] = useState<AdmissionLeadStatus>(
    pending.leadStatus === "CONVERTED" ? "CONTACTED" : pending.leadStatus,
  );
  const [priority, setPriority] = useState<LeadCallPriority | "">("");
  const [error, setError] = useState<string | null>(null);

  const statusChoices = statusOptionsFor(
    pending.leadStatus === "CONVERTED" ? "CONTACTED" : pending.leadStatus,
  );

  function dismiss() {
    clearLeadPostCallPending();
    onClose();
  }

  function save() {
    if (!pending) return;
    if (!outcome) {
      setError("Select a call outcome.");
      return;
    }
    setError(null);

    const remarkParts: string[] = [];
    if (priority) remarkParts.push(`Priority: ${LEAD_CALL_PRIORITY_LABELS[priority]}.`);
    if (notes.trim()) remarkParts.push(notes.trim());

    const form = new FormData();
    form.set("institutionId", pending.institutionId);
    form.set("leadId", pending.leadId);
    form.set("outcome", outcome);
    form.set("clientManaged", "true");
    form.set("clientRequestId", createClientRequestId());
    form.set("currentStatus", pending.leadStatus);
    form.set("leadStatus", leadStatus);
    if (remarkParts.length > 0) form.set("remarks", remarkParts.join(" "));

    // List modal has no due-date field — schedule +1 day when outcome needs a follow-up.
    if (outcome === "CALLBACK_REQUESTED" || outcome === "FOLLOW_UP_REQUIRED") {
      form.set("followupDueAt", defaultFollowupDueAtIso());
      form.set("createFollowupAfterCall", "true");
      form.set(
        "followupSummary",
        outcome === "CALLBACK_REQUESTED"
          ? "Call back requested after phone call."
          : "Follow-up required after phone call.",
      );
    }

    const optimisticLeadId = pending.leadId;
    const optimisticStatus = leadStatus;
    const optimisticOutcome = outcome;

    // Hide modal + paint Journey badge immediately; persist in the background.
    clearLeadPostCallPending();
    onClose();
    onSaved?.({
      leadId: optimisticLeadId,
      leadStatus: optimisticStatus,
      callOutcome: optimisticOutcome,
    });

    startSave(async () => {
      const result = await logLeadListCallOutcomeAction(form);
      if (!result.ok) {
        report({ ok: false, message: result.message || "Could not save call outcome." });
        return;
      }
      report({ ok: true, message: result.message || "Call logged." });
      if (result.leadStatus && result.leadStatus !== optimisticStatus) {
        onSaved?.({
          leadId: result.leadId || optimisticLeadId,
          leadStatus: result.leadStatus,
          callOutcome: result.callOutcome ?? optimisticOutcome,
        });
      }
    });
  }

  return (
    <AdmissionsModal
      open={open}
      onClose={dismiss}
      title="Log call outcome"
      description={pending.leadLabel}
      size="md"
      footer={
        <>
          <Button type="button" variant="outline" size="sm" onClick={dismiss} disabled={pendingSave}>
            Later
          </Button>
          <Button
            type="submit"
            form={formId}
            size="sm"
            disabled={pendingSave}
            loading={pendingSave}
          >
            Save call outcome
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <AdmissionsField id="lead-list-call-outcome" label="Call outcome" required>
          <select
            id="lead-list-call-outcome"
            required
            value={outcome}
            onChange={(event) =>
              setOutcome(event.target.value as AdmissionLeadCallOutcome | "")
            }
            className={cn(
              admissionsControlClassName,
              !outcome && "border-[var(--issm-amber-border)]",
            )}
          >
            <option value="">Select outcome…</option>
            {LEAD_LIST_CALL_OUTCOME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.description
                  ? `${option.label} – ${option.description}`
                  : option.label}
              </option>
            ))}
          </select>
        </AdmissionsField>

        <AdmissionsField id="lead-list-call-notes" label="Notes">
          <textarea
            id="lead-list-call-notes"
            rows={3}
            maxLength={1000}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className={admissionsTextareaClassName}
            placeholder="What was discussed?"
          />
        </AdmissionsField>

        <AdmissionsField id="lead-list-call-status" label="Lead status">
          <select
            id="lead-list-call-status"
            value={leadStatus}
            onChange={(event) => setLeadStatus(event.target.value as AdmissionLeadStatus)}
            className={admissionsControlClassName}
            disabled={pending.leadStatus === "CONVERTED"}
          >
            {statusChoices.map((value) => (
              <option key={value} value={value}>
                {ADMISSION_LEAD_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </AdmissionsField>

        <AdmissionsField id="lead-list-call-priority" label="Priority">
          <select
            id="lead-list-call-priority"
            value={priority}
            onChange={(event) => setPriority(event.target.value as LeadCallPriority | "")}
            className={admissionsControlClassName}
          >
            <option value="">Not set</option>
            {LEAD_CALL_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {LEAD_CALL_PRIORITY_LABELS[value]}
              </option>
            ))}
          </select>
        </AdmissionsField>

        {error ? (
          <p className="m-0 text-sm text-[var(--issm-danger)]" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </AdmissionsModal>
  );
}
