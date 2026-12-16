"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  AdmissionsField,
  AdmissionsModal,
  admissionsControlClassName,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import {
  callVisualStateFromOutcome,
  type LeadCallSummary,
} from "@/lib/admissions/lead-communication-status";
import {
  initialCallOutcomeLeadStatus,
  leadCallOutcomeFormKey,
  LEAD_POST_CALL_STORAGE_KEY,
  resolveLeadPostCallHostState,
  type LeadPostCallPending,
} from "@/lib/admissions/lead-post-call";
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

export type { LeadPostCallPending } from "@/lib/admissions/lead-post-call";
export {
  initialCallOutcomeLeadStatus,
  leadCallOutcomeFormKey,
  LEAD_POST_CALL_MIN_AGE_MS,
  resolveLeadPostCallHostState,
} from "@/lib/admissions/lead-post-call";

export type LeadPostCallSaved = {
  leadId: string;
  leadStatus?: AdmissionLeadStatus;
  callOutcome?: AdmissionLeadCallOutcome;
  callSummary?: LeadCallSummary;
};

export const LEAD_CALL_PRIORITIES = ["HOT", "WARM", "COLD"] as const;
export type LeadCallPriority = (typeof LEAD_CALL_PRIORITIES)[number];

export const LEAD_CALL_PRIORITY_LABELS: Record<LeadCallPriority, string> = {
  HOT: "Hot",
  WARM: "Warm",
  COLD: "Cold",
};

function createClientRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `call-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function writeLeadPostCallPending(pending: LeadPostCallPending) {
  try {
    sessionStorage.setItem(LEAD_POST_CALL_STORAGE_KEY, JSON.stringify(pending));
  } catch {
    // Private mode / quota — modal still works via in-memory parent state.
  }
}

export function readLeadPostCallPending(): LeadPostCallPending | null {
  try {
    const raw = sessionStorage.getItem(LEAD_POST_CALL_STORAGE_KEY);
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
    sessionStorage.removeItem(LEAD_POST_CALL_STORAGE_KEY);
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

function createInitialHostState(): {
  pending: LeadPostCallPending | null;
  open: boolean;
} {
  if (typeof window === "undefined") {
    return { pending: null, open: false };
  }
  return resolveLeadPostCallHostState({
    pending: readLeadPostCallPending(),
    now: Date.now(),
    visibilityState: document.visibilityState,
  });
}

/** Single Lead Desk host — opens after returning from the phone dialer. */
export function LeadListPostCallHost({
  onSaved,
}: {
  onSaved?: (result: LeadPostCallSaved) => void;
}) {
  const [host, setHost] = useState(createInitialHostState);

  useEffect(() => {
    function maybeOpen() {
      const next = resolveLeadPostCallHostState({
        pending: readLeadPostCallPending(),
        now: Date.now(),
        visibilityState: document.visibilityState,
      });
      if (!next.open || !next.pending) return;
      setHost(next);
    }

    document.addEventListener("visibilitychange", maybeOpen);
    window.addEventListener("focus", maybeOpen);
    return () => {
      document.removeEventListener("visibilitychange", maybeOpen);
      window.removeEventListener("focus", maybeOpen);
    };
  }, []);

  return (
    <LeadListCallOutcomeModal
      pending={host.pending}
      open={host.open}
      onClose={() => {
        setHost({ pending: null, open: false });
        clearLeadPostCallPending();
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
      key={leadCallOutcomeFormKey(pending)}
      pending={pending}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function LeadListCallOutcomeModalForm({
  pending,
  onClose,
  onSaved,
}: {
  pending: LeadPostCallPending;
  onClose: () => void;
  onSaved?: (result: LeadPostCallSaved) => void;
}) {
  const formId = useId();
  const { report } = useGuardedMutation();
  const [pendingSave, startSave] = useTransition();
  const [outcome, setOutcome] = useState<AdmissionLeadCallOutcome | "">("");
  const [notes, setNotes] = useState("");
  const [durationSeconds, setDurationSeconds] = useState("");
  const [leadStatus, setLeadStatus] = useState<AdmissionLeadStatus>(() =>
    initialCallOutcomeLeadStatus(pending.leadStatus),
  );
  const [priority, setPriority] = useState<LeadCallPriority | "">("");
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef<string | null>(null);
  const callSavedRef = useRef(false);

  function resetRequestIdIfUnsaved() {
    if (!callSavedRef.current) {
      requestIdRef.current = null;
    }
  }

  const statusChoices = statusOptionsFor(initialCallOutcomeLeadStatus(pending.leadStatus));

  function dismiss() {
    clearLeadPostCallPending();
    onClose();
  }

  function save() {
    if (pendingSave) return;
    if (!outcome) {
      setError("Select a call outcome.");
      return;
    }
    const trimmedDuration = durationSeconds.trim();
    if (trimmedDuration && (!/^\d+$/.test(trimmedDuration) || Number(trimmedDuration) > 86400)) {
      setError("Enter call duration in seconds between 0 and 86400.");
      return;
    }
    setError(null);

    if (!requestIdRef.current) {
      requestIdRef.current = createClientRequestId();
    }

    const remarkParts: string[] = [];
    if (priority) remarkParts.push(`Priority: ${LEAD_CALL_PRIORITY_LABELS[priority]}.`);
    if (notes.trim()) remarkParts.push(notes.trim());

    const calledAtIso = Number.isFinite(pending.startedAt)
      ? new Date(pending.startedAt).toISOString()
      : new Date().toISOString();

    const form = new FormData();
    form.set("institutionId", pending.institutionId);
    form.set("leadId", pending.leadId);
    form.set("outcome", outcome);
    form.set("calledAt", calledAtIso);
    form.set("clientManaged", "true");
    form.set("clientRequestId", requestIdRef.current);
    form.set("currentStatus", pending.leadStatus);
    form.set("leadStatus", leadStatus);
    if (trimmedDuration) form.set("durationSeconds", trimmedDuration);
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

    const targetLeadId = pending.leadId;
    const submittedOutcome = outcome;

    // Wait for confirmed persistence before closing modal or updating row indicators.
    startSave(async () => {
      try {
        const result = await logLeadListCallOutcomeAction(form);
        if (!result.ok) {
          const message = result.message || "Could not save call outcome.";
          if (result.callSaved) {
            callSavedRef.current = true;
            const savedOutcome = result.callOutcome ?? submittedOutcome;
            onSaved?.({
              leadId: result.leadId || targetLeadId,
              ...(result.leadStatus ? { leadStatus: result.leadStatus } : null),
              callOutcome: savedOutcome,
              callSummary: {
                state: callVisualStateFromOutcome(savedOutcome),
                outcome: savedOutcome,
                occurredAt: result.calledAt ?? calledAtIso,
                staffName: result.staffName ?? null,
              },
            });
          }
          setError(message);
          report({ ok: false, message });
          return;
        }
        const savedOutcome = result.callOutcome ?? submittedOutcome;
        const callSummary: LeadCallSummary = {
          state: callVisualStateFromOutcome(savedOutcome),
          outcome: savedOutcome,
          occurredAt: result.calledAt ?? calledAtIso,
          staffName: result.staffName ?? null,
        };
        requestIdRef.current = null;
        callSavedRef.current = false;
        clearLeadPostCallPending();
        onClose();
        report({ ok: true, message: result.message || "Call logged." });
        onSaved?.({
          leadId: result.leadId || targetLeadId,
          leadStatus: result.leadStatus ?? leadStatus,
          callOutcome: savedOutcome,
          callSummary,
        });
      } catch {
        const message = "Could not save call outcome. Please retry.";
        setError(message);
        report({ ok: false, message });
      }
    });
  }

  return (
    <AdmissionsModal
      open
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
            onChange={(event) => {
              resetRequestIdIfUnsaved();
              setOutcome(event.target.value as AdmissionLeadCallOutcome | "");
            }}
            className={cn(
              admissionsControlClassName,
              !outcome && "border-[var(--issm-amber-border)]",
            )}
          >
            <option value="">Select outcome…</option>
            {LEAD_LIST_CALL_OUTCOME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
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
            onChange={(event) => {
              resetRequestIdIfUnsaved();
              setNotes(event.target.value);
            }}
            className={admissionsTextareaClassName}
            placeholder="What was discussed?"
          />
        </AdmissionsField>

        <AdmissionsField id="lead-list-call-duration" label="Duration (seconds)">
          <input
            id="lead-list-call-duration"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={durationSeconds}
            onChange={(event) => {
              resetRequestIdIfUnsaved();
              setDurationSeconds(event.target.value.replace(/[^\d]/g, ""));
            }}
            className={admissionsControlClassName}
            placeholder="Optional (e.g. 120)"
          />
        </AdmissionsField>

        <AdmissionsField id="lead-list-call-status" label="Lead status">
          <select
            id="lead-list-call-status"
            value={leadStatus}
            onChange={(event) => {
              resetRequestIdIfUnsaved();
              setLeadStatus(event.target.value as AdmissionLeadStatus);
            }}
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
            onChange={(event) => {
              resetRequestIdIfUnsaved();
              setPriority(event.target.value as LeadCallPriority | "");
            }}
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
