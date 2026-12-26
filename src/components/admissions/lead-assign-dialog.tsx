"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import { AdmissionsErrorState, AdmissionsField, admissionsControlClassName } from "@/components/admissions/ui";
import { assignLeadAction } from "@/server/actions/admissions-leads";
import { bulkAssignLeadsAction, reassignLeadAction } from "@/server/actions/admissions-lead-assignment";
import { ADMISSIONS_STAFF_ROLE_LABELS, type AdmissionsStaffRole } from "@/types/admissions";

type StaffOption = {
  id: string;
  full_name: string;
  email: string;
  role_code: string;
  assigned_lead_count?: number;
};

type SingleTarget = {
  mode: "single";
  leadId: string;
  leadLabel: string;
  currentOwnerId: string | null;
  currentOwnerName: string | null;
};

type BulkTarget = {
  mode: "bulk";
  operationType?: "assign" | "reassign";
  leadIds: string[];
  fromCounsellorUserId?: string | null;
  /** Selected leads with no current owner (first assignment). */
  unassignedCount?: number;
  /** Selected leads that already have an owner (reassignment). */
  assignedCount?: number;
};

export type LeadAssignTarget = SingleTarget | BulkTarget;

function roleLabel(code: string) {
  if (code in ADMISSIONS_STAFF_ROLE_LABELS) {
    return ADMISSIONS_STAFF_ROLE_LABELS[code as AdmissionsStaffRole];
  }
  return code.replaceAll("_", " ");
}

function assignDialogKey(target: LeadAssignTarget) {
  return target.mode === "bulk"
    ? `bulk:${target.leadIds.join(",")}:${target.fromCounsellorUserId ?? ""}:${target.assignedCount ?? ""}:${target.unassignedCount ?? ""}`
    : `single:${target.leadId}:${target.currentOwnerId ?? "none"}`;
}

export function LeadAssignDialog({
  open,
  onClose,
  onSuccess,
  target,
  staffOptions,
  institutionId,
  expectedActorUserId,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  target: LeadAssignTarget | null;
  staffOptions: StaffOption[];
  institutionId: string;
  expectedActorUserId?: string;
}) {
  if (!target || !open) return null;

  return (
    <LeadAssignDialogBody
      key={assignDialogKey(target)}
      onClose={onClose}
      onSuccess={onSuccess}
      target={target}
      staffOptions={staffOptions}
      institutionId={institutionId}
      expectedActorUserId={expectedActorUserId}
    />
  );
}

function LeadAssignDialogBody({
  onClose,
  onSuccess,
  target,
  staffOptions,
  institutionId,
  expectedActorUserId,
}: {
  onClose: () => void;
  onSuccess?: () => void;
  target: LeadAssignTarget;
  staffOptions: StaffOption[];
  institutionId: string;
  expectedActorUserId?: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [useEngine, setUseEngine] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [adminRemarks, setAdminRemarks] = useState("");

  const isReassign = target.mode === "single" && Boolean(target.currentOwnerId);
  const bulkAssignedCount =
    target.mode === "bulk"
      ? typeof target.assignedCount === "number"
        ? target.assignedCount
        : target.fromCounsellorUserId
          ? target.leadIds.length
          : null
      : null;
  const bulkUnassignedCount =
    target.mode === "bulk"
      ? typeof target.unassignedCount === "number"
        ? target.unassignedCount
        : bulkAssignedCount == null
          ? null
          : Math.max(0, target.leadIds.length - (bulkAssignedCount ?? 0))
      : null;
  const isMixed =
    target.mode === "bulk" &&
    bulkAssignedCount !== null &&
    bulkUnassignedCount !== null &&
    bulkAssignedCount > 0 &&
    bulkUnassignedCount > 0;
  const isPureReassign =
    target.mode === "bulk" &&
    (target.operationType === "reassign" || (bulkAssignedCount !== null && bulkAssignedCount > 0 && bulkUnassignedCount === 0));
  const bulkNeedsReason =
    target.mode === "bulk" &&
    (target.operationType === "reassign" || (bulkAssignedCount == null ? true : bulkAssignedCount > 0));
  const needsReassignConfirm = isReassign || isPureReassign || (target.mode === "bulk" && bulkNeedsReason && !isMixed);
  const showReasonField = isReassign || target.mode === "bulk" || target.mode === "single";
  const reasonRequired = isReassign || isPureReassign;

  const title =
    target.mode === "bulk"
      ? isMixed
        ? `Mixed Lead Selection (${target.leadIds.length} leads)`
        : isPureReassign
          ? `Reassign ${target.leadIds.length} lead${target.leadIds.length === 1 ? "" : "s"}`
          : `Assign ${target.leadIds.length} lead${target.leadIds.length === 1 ? "" : "s"}`
      : isReassign
        ? "Reassign Lead"
        : "Assign Lead";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staffOptions;
    return staffOptions.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.role_code.toLowerCase().includes(q),
    );
  }, [staffOptions, search]);

  type Result =
    | { ok: true; message: string; skipped?: Array<{ leadId: string; reason: string }> }
    | { ok: false; message: string };

  const [result, action, pending] = useActionState(
    async (_prev: Result | null, formData: FormData): Promise<Result> => {
      const assignee = String(formData.get("assigneeUserId") ?? "").trim();
      const nextReason = String(formData.get("reason") ?? "").trim();
      const remarks = String(formData.get("adminRemarks") ?? "").trim();
      formData.delete("assigneeChoice");

      if (target.mode === "bulk") {
        if (isMixed) {
          return {
            ok: false,
            message:
              "Selected leads contain both unassigned and assigned leads. Please process first assignments and reassignments separately.",
          };
        }
        if (reasonRequired && !nextReason) {
          return { ok: false, message: "A reason is required when reassigning one or more leads." };
        }
        if (needsReassignConfirm && !confirmed) {
          return { ok: false, message: "Confirm reassignment before continuing." };
        }
        const bulkData = new FormData();
        bulkData.set("leadIds", target.leadIds.join(","));
        if (nextReason) bulkData.set("reason", nextReason);
        if (remarks) bulkData.set("adminRemarks", remarks);
        if (expectedActorUserId) bulkData.set("expectedActorUserId", expectedActorUserId);
        if (target.fromCounsellorUserId) {
          bulkData.set("fromCounsellorUserId", target.fromCounsellorUserId);
        }
        if (useEngine) {
          bulkData.set("useEngine", "true");
        } else {
          if (!assignee) return { ok: false, message: "Select a team member." };
          bulkData.set("assigneeUserId", assignee);
        }
        const bulk = await bulkAssignLeadsAction(bulkData);
        if (bulk.ok) {
          onSuccess?.();
          router.refresh();
          onClose();
          return {
            ok: true,
            message: bulk.message,
            skipped: bulk.skipped,
          };
        }
        return { ok: false, message: bulk.message };
      }

      if (!assignee) return { ok: false, message: "Select a team member." };

      if (target.currentOwnerId) {
        if (!nextReason) return { ok: false, message: "A reason is required to reassign." };
        if (!confirmed) {
          return { ok: false, message: "Confirm reassignment before continuing." };
        }
        const reassignData = new FormData();
        reassignData.set("leadId", target.leadId);
        reassignData.set("newAssigneeUserId", assignee);
        reassignData.set("reason", nextReason);
        if (remarks) reassignData.set("adminRemarks", remarks);
        reassignData.set("expectedPreviousOwnerUserId", target.currentOwnerId);
        if (expectedActorUserId) reassignData.set("expectedActorUserId", expectedActorUserId);
        const reassign = await reassignLeadAction(reassignData);
        if (reassign.ok) {
          onSuccess?.();
          router.refresh();
          onClose();
          return { ok: true, message: reassign.message };
        }
        return { ok: false, message: reassign.message };
      }

      const assignData = new FormData();
      assignData.set("id", target.leadId);
      assignData.set("assignedToUserId", assignee);
      assignData.set("institutionId", institutionId);
      if (nextReason) assignData.set("reason", nextReason);
      if (remarks) assignData.set("adminRemarks", remarks);
      if (expectedActorUserId) assignData.set("expectedActorUserId", expectedActorUserId);
      const assign = await assignLeadAction(assignData);
      if (assign.ok) {
        onSuccess?.();
        router.refresh();
        onClose();
        return { ok: true, message: assign.message };
      }
      return { ok: false, message: assign.message };
    },
    null,
  );
  useActionResultToast(result);

  const selectedStaff = staffOptions.find((s) => s.id === selectedId);

  const submitDisabled =
    pending ||
    isMixed ||
    (needsReassignConfirm && !confirmed) ||
    (!selectedId && !(target.mode === "bulk" && useEngine)) ||
    (reasonRequired && !reason.trim());

  return (
    <AdmissionsModal
      open
      onClose={onClose}
      title={title}
      description={
        target.mode === "bulk"
          ? isPureReassign
            ? `Reassign ${target.leadIds.length} selected lead${target.leadIds.length === 1 ? "" : "s"} to another counsellor.`
            : `Assign ${target.leadIds.length} selected lead${target.leadIds.length === 1 ? "" : "s"} to one counsellor.`
          : target.leadLabel
      }
      size="md"
      footer={
        <>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="lead-assign-form" size="sm" disabled={submitDisabled}>
            {pending
              ? "Assigning…"
              : target.mode === "bulk"
                ? isPureReassign || (!target.operationType && bulkNeedsReason && !isMixed)
                  ? `Reassign ${target.leadIds.length} leads`
                  : `Assign ${target.leadIds.length} leads`
                : isReassign
                  ? "Confirm Reassignment"
                  : "Assign Lead"}
          </Button>
        </>
      }
    >
      <form data-issm-confirm="save" id="lead-assign-form" action={action} className="space-y-4">
        {target.mode === "single" && isReassign ? (
          <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-sm">
            <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Current Counsellor
            </p>
            <p className="m-0 mt-0.5 font-semibold text-[var(--issm-ink)]">
              {target.currentOwnerName ?? "Assigned"}
            </p>
            <p className="m-0 mt-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              New Counsellor
            </p>
            <p className="m-0 mt-0.5 font-semibold text-[var(--issm-ink)]">
              {selectedStaff ? selectedStaff.full_name : "Select a team member below"}
            </p>
          </div>
        ) : null}

        {target.mode === "bulk" ? (
          <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-sm">
            <p className="m-0 font-semibold text-[var(--issm-ink)]">
              {target.leadIds.length} lead{target.leadIds.length === 1 ? "" : "s"} selected
            </p>
            {isPureReassign ? (
              <>
                <p className="m-0 mt-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  New Counsellor
                </p>
                <p className="m-0 mt-0.5 font-semibold text-[var(--issm-ink)]">
                  {selectedStaff ? selectedStaff.full_name : "Select a team member below"}
                </p>
              </>
            ) : null}
            {bulkAssignedCount != null && bulkUnassignedCount != null ? (
              <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                {bulkUnassignedCount} first assignment
                {bulkUnassignedCount === 1 ? "" : "s"}
                {" · "}
                {bulkAssignedCount} reassignment{bulkAssignedCount === 1 ? "" : "s"}
              </p>
            ) : (
              <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                Ownership will be re-checked on the server before applying changes.
              </p>
            )}
            {isMixed ? (
              <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs font-semibold text-amber-900">
                Mixed selection detected ({bulkUnassignedCount} first assignment(s) and {bulkAssignedCount} reassignment(s)).
                Mixed assignment is disabled. Please cancel and process first assignments and reassignments separately.
              </div>
            ) : isPureReassign || bulkNeedsReason ? (
              <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">
                A reason is required because one or more selected leads already have an owner.
              </p>
            ) : (
              <p className="m-0 mt-2 text-xs text-[var(--issm-muted)]">
                Reason is optional for first assignment. Any reason you enter is stored on the audit
                event.
              </p>
            )}
          </div>
        ) : null}

        <AdmissionsField id="assign-search" label="Search team member">
          <Input
            id="assign-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, email, or role…"
            autoComplete="off"
          />
        </AdmissionsField>

        <input type="hidden" name="assigneeUserId" value={selectedId} />

        <fieldset className="m-0 max-h-64 space-y-1 overflow-y-auto rounded-lg border border-[var(--issm-line)] p-1">
          <legend className="sr-only">Team members</legend>
          {filtered.length === 0 ? (
            <p className="m-0 px-3 py-4 text-sm text-[var(--issm-muted)]">No matching staff.</p>
          ) : (
            filtered.map((staff) => {
              const selected = selectedId === staff.id;
              return (
                <label
                  key={staff.id}
                  className={
                    selected
                      ? "flex cursor-pointer items-center gap-3 rounded-md bg-[var(--issm-brand-soft)] px-3 py-2.5"
                      : "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 hover:bg-[var(--issm-bg)]"
                  }
                >
                  <input
                    type="radio"
                    name="assigneeChoice"
                    value={staff.id}
                    checked={selected}
                    onChange={() => setSelectedId(staff.id)}
                    className="sr-only"
                  />
                  <span
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--issm-navy)] text-xs font-bold text-white"
                    aria-hidden
                  >
                    {staff.full_name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--issm-ink)]">
                      {staff.full_name}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--issm-muted)]">
                      {roleLabel(staff.role_code)} · {staff.email}
                      {typeof staff.assigned_lead_count === "number"
                        ? ` · ${staff.assigned_lead_count} active`
                        : ""}
                    </span>
                  </span>
                </label>
              );
            })
          )}
        </fieldset>

        {target.mode === "bulk" ? (
          <label className="flex items-center gap-2 text-sm text-[var(--issm-ink)]">
            <input
              type="checkbox"
              name="useEngine"
              value="true"
              checked={useEngine}
              onChange={(event) => setUseEngine(event.target.checked)}
            />
            Use assignment engine
          </label>
        ) : null}

        {showReasonField ? (
          <AdmissionsField
            id="reason"
            label={
              reasonRequired ? "Reason for Reassignment (Required)" : "Reason (Optional)"
            }
            help={
              reasonRequired
                ? "Enter a meaningful reason. Empty or whitespace-only values are rejected."
                : "Optional. If provided, it is stored on the assignment audit event."
            }
          >
            <textarea
              id="reason"
              name="reason"
              rows={2}
              required={reasonRequired}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className={admissionsControlClassName}
              placeholder={
                reasonRequired
                  ? "Why is this lead being reassigned?"
                  : "Optional assignment note"
              }
            />
          </AdmissionsField>
        ) : null}

        <AdmissionsField id="admin-remarks" label="Optional Remarks" help="Internal note for the audit trail.">
          <textarea
            id="admin-remarks"
            name="adminRemarks"
            rows={2}
            value={adminRemarks}
            onChange={(event) => setAdminRemarks(event.target.value)}
            className={admissionsControlClassName}
            placeholder="Internal note (optional)"
          />
        </AdmissionsField>

        {needsReassignConfirm ? (
          <label className="flex items-start gap-2 text-sm text-[var(--issm-ink)]">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-1"
            />
            <span>
              Confirm Reassignment — I understand ownership and open follow-ups tied to the previous
              counsellor will move to the new counsellor.
            </span>
          </label>
        ) : null}

        {result && !result.ok ? (
          <div className="space-y-2">
            <AdmissionsErrorState title="Assignment failed" description={result.message} />
            {/active session switched/i.test(result.message) ? (
              <div className="flex justify-end">
                <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()}>
                  Refresh workspace
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {result?.ok && result.skipped && result.skipped.length > 0 ? (
          <div className="rounded-lg border border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 px-3 py-2 text-xs">
            <p className="m-0 font-semibold text-[var(--issm-ink)]">{result.message}</p>
            <ul className="mt-1 list-disc pl-4 text-[var(--issm-muted)]">
              {result.skipped.map((skip) => (
                <li key={skip.leadId}>
                  {skip.leadId.slice(0, 8)}…: {skip.reason}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </form>
    </AdmissionsModal>
  );
}
