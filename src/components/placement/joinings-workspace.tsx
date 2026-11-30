"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useMemo, useState } from "react";
import { Eye, Pencil } from "lucide-react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSectionHeading,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import { PlacementJoiningStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
} from "@/components/placement/placement-table";
import {
  correctPlacementJoiningAction,
  createPlacementJoiningAction,
  finalizePlacementJoiningJoinedAction,
  finalizePlacementJoiningNotJoinedAction,
  updatePlacementJoiningAwaitingAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_JOINING_STATUSES,
  PLACEMENT_NOT_JOINED_REASON_LABELS,
  PLACEMENT_NOT_JOINED_REASONS,
  type PlacementJoining,
  type PlacementJoiningStatus,
  type PlacementNotJoinedReason,
} from "@/types/placement";
import { cn } from "@/lib/utils";

function MutationSuccessWatcher({
  result,
  onSuccess,
}: {
  result: PlacementActionResult | null;
  onSuccess: (message: string) => void;
}) {
  useEffect(() => {
    if (result?.ok) onSuccess(result.message);
  }, [result, onSuccess]);
  return null;
}

type EligibleOffer = {
  offerId: string;
  studentId: string;
  registerNumber: string;
  fullName: string;
  offeredRole: string;
  expectedJoiningDate: string | null;
};

type ModalKind =
  | null
  | { kind: "create" }
  | { kind: "edit"; joining: PlacementJoining }
  | { kind: "markJoined"; joining: PlacementJoining }
  | { kind: "markNotJoined"; joining: PlacementJoining }
  | { kind: "correct"; joining: PlacementJoining }
  | { kind: "details"; joining: PlacementJoining };

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return value.length >= 10 ? value.slice(0, 10) : value;
}

const STATUS_FILTER_OPTIONS: Array<{ value: "ALL" | PlacementJoiningStatus; label: string }> = [
  { value: "ALL", label: "All statuses" },
  ...PLACEMENT_JOINING_STATUSES.map((status) => ({
    value: status,
    label: PLACEMENT_JOINING_STATUS_LABELS[status],
  })),
];

export function JoiningsWorkspace({
  drive: _drive,
  driveId,
  joinings,
  eligibleOffers,
  canFinalize,
  canCorrect,
  configured,
  loadError,
}: {
  drive: Record<string, unknown>;
  driveId: string;
  joinings: PlacementJoining[];
  eligibleOffers: EligibleOffer[];
  canFinalize: boolean;
  canCorrect: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const [statusFilter, setStatusFilter] = useState<"ALL" | PlacementJoiningStatus>("ALL");
  const [modal, setModal] = useState<ModalKind>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [notJoinedReason, setNotJoinedReason] = useState<PlacementNotJoinedReason | "">(
    "",
  );
  const [correctStatus, setCorrectStatus] = useState<"JOINED" | "NOT_JOINED">("JOINED");
  const [correctNotJoinedReason, setCorrectNotJoinedReason] = useState<
    PlacementNotJoinedReason | ""
  >("");

  const [createState, createAction, createPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementJoiningAction(formData),
    null,
  );
  useActionResultToast(createState);
  const [editState, editAction, editPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      updatePlacementJoiningAwaitingAction(formData),
    null,
  );
  useActionResultToast(editState);
  const [joinedState, joinedAction, joinedPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      finalizePlacementJoiningJoinedAction(formData),
    null,
  );
  useActionResultToast(joinedState);
  const [notJoinedState, notJoinedAction, notJoinedPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      finalizePlacementJoiningNotJoinedAction(formData),
    null,
  );
  useActionResultToast(notJoinedState);
  const [correctState, correctAction, correctPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      correctPlacementJoiningAction(formData),
    null,
  );
  useActionResultToast(correctState);

  const counts = useMemo(() => {
    const byStatus = Object.fromEntries(PLACEMENT_JOINING_STATUSES.map((s) => [s, 0])) as Record<
      PlacementJoiningStatus,
      number
    >;
    for (const row of joinings) {
      byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    }
    return {
      total: joinings.length,
      awaiting: byStatus.AWAITING_JOINING,
      joined: byStatus.JOINED,
      notJoined: byStatus.NOT_JOINED,
      eligible: eligibleOffers.length,
    };
  }, [joinings, eligibleOffers.length]);

  const statusRows = useMemo(
    () =>
      statusFilter === "ALL" ? joinings : joinings.filter((row) => row.status === statusFilter),
    [joinings, statusFilter],
  );
  const columns = useMemo<IssmDataTableColumn<PlacementJoining>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) =>
          [row.register_number, row.full_name, row.employee_id, row.joining_reference]
            .filter(Boolean)
            .join(" "),
      },
      { key: "offered_role", label: "Offer role", getValue: (row) => row.offered_role ?? "" },
      {
        key: "expected_joining_date",
        label: "Expected joining",
        getValue: (row) => row.expected_joining_date ?? "",
      },
      {
        key: "actual_joining_date",
        label: "Actual joining",
        getValue: (row) => (row.status === "JOINED" ? (row.actual_joining_date ?? "") : ""),
      },
      { key: "employee_id", label: "Employee ID", getValue: (row) => row.employee_id ?? "" },
      { key: "status", label: "Status", getValue: (row) => row.status },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  const handleMutationSuccess = (message: string) => {
    setFeedback(message);
    setModal(null);
    setNotJoinedReason("");
    setCorrectNotJoinedReason("");
  };

  const openCorrect = (joining: PlacementJoining) => {
    setCorrectStatus(joining.status === "NOT_JOINED" ? "NOT_JOINED" : "JOINED");
    setCorrectNotJoinedReason(joining.not_joined_reason ?? "");
    setModal({ kind: "correct", joining });
  };

  const openMarkNotJoined = (joining: PlacementJoining) => {
    setNotJoinedReason("");
    setModal({ kind: "markNotJoined", joining });
  };

  if (!configured) {
    return (
      <PlacementEmptyState
        title="Database is not configured"
        description="Joining records cannot be loaded until Supabase is configured."
      />
    );
  }

  if (loadError) {
    return (
      <PlacementEmptyState title="Could not load joining records" description={loadError} />
    );
  }

  return (
    <div className="space-y-4">
      <MutationSuccessWatcher result={createState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={editState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={joinedState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={notJoinedState} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={correctState} onSuccess={handleMutationSuccess} />

      <PlacementSectionHeading
        title="Joining"
        description=""
      />

      {feedback ? <PlacementFeedback ok message={feedback} /> : null}
      {createState && !createState.ok ? (
        <PlacementFeedback ok={false} message={createState.message} />
      ) : null}
      {editState && !editState.ok ? (
        <PlacementFeedback ok={false} message={editState.message} />
      ) : null}
      {joinedState && !joinedState.ok ? (
        <PlacementFeedback ok={false} message={joinedState.message} />
      ) : null}
      {notJoinedState && !notJoinedState.ok ? (
        <PlacementFeedback ok={false} message={notJoinedState.message} />
      ) : null}
      {correctState && !correctState.ok ? (
        <PlacementFeedback ok={false} message={correctState.message} />
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="text-base">Joining pipeline</CardTitle>
            <CardDescription>
              Eligible ACCEPTED offers without a joining record: {counts.eligible}.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="compact"
            onClick={() => setModal({ kind: "create" })}
            disabled={eligibleOffers.length === 0}
          >
            Add Joining Record
          </Button>
        </CardHeader>
      </Card>

      <PlacementSummaryStats
        items={[
          { label: "Joining records", value: counts.total },
          { label: "Awaiting Joining", value: counts.awaiting },
          { label: "Joined", value: counts.joined },
          { label: "Not Joined", value: counts.notJoined },
        ]}
      />

      <div className="academic-filter-row flex flex-col gap-2 lg:flex-row lg:items-end">
        <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:w-48">
          Status
          <select
            className={PLACEMENT_FILTER_SELECT}
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as "ALL" | PlacementJoiningStatus)
            }
          >
            {STATUS_FILTER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {joinings.length === 0 ? (
        <PlacementEmptyState
          title="No joining records yet"
          description={
            eligibleOffers.length > 0
              ? "Add a joining record from an eligible ACCEPTED offer."
              : "Joining requires an ACCEPTED offer that does not already have a joining record."
          }
        />
      ) : null}

      {joinings.length > 0 ? (
        <div className="issm-placements-directory">
          <IssmDataTable
            tableId="placement-joinings"
            rows={statusRows}
            columns={columns}
            getRowKey={(joining) => joining.id}
            emptyMessage="No joining records match"
            searchPlaceholder="Register number, student, or employee ID"
            tableClassName="min-w-[980px]"
            renderRow={(joining) => {
              const studentLabel = `${joining.register_number ?? "—"} · ${joining.full_name ?? "Student"}`;
              return (
                <>
                  <td className={PLACEMENT_TD}>
                    <div className="font-medium text-[var(--issm-navy)]">{studentLabel}</div>
                    {joining.joining_reference ? (
                      <div className="mt-0.5 text-xs text-[var(--issm-muted)]">
                        Ref {joining.joining_reference}
                      </div>
                    ) : null}
                  </td>
                  <td className={PLACEMENT_TD}>{joining.offered_role || "—"}</td>
                  <td className={PLACEMENT_TD}>{formatDate(joining.expected_joining_date)}</td>
                  <td className={PLACEMENT_TD}>
                    {joining.status === "JOINED"
                      ? formatDate(joining.actual_joining_date)
                      : "—"}
                  </td>
                  <td className={PLACEMENT_TD}>{joining.employee_id || "—"}</td>
                  <td className={PLACEMENT_TD}>
                    <PlacementJoiningStatusBadge status={joining.status} />
                    {joining.status === "NOT_JOINED" && joining.not_joined_reason ? (
                      <div className="mt-0.5 text-xs text-[var(--issm-muted)]">
                        {PLACEMENT_NOT_JOINED_REASON_LABELS[joining.not_joined_reason]}
                      </div>
                    ) : null}
                  </td>
                  <td className={cn(PLACEMENT_TD, PLACEMENT_ROW_ACTIONS_CELL)}>
                    <div className="flex flex-wrap justify-end gap-1">
                      <button
                        type="button"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-input text-[var(--issm-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]"
                        title="View"
                        aria-label="View"
                        onClick={() => setModal({ kind: "details", joining })}
                      >
                        <Eye className="h-4 w-4" aria-hidden />
                      </button>
                      {canFinalize ? (
                        joining.status === "AWAITING_JOINING" ? (
                          <button
                            type="button"
                            className={PLACEMENT_ROW_ACTION}
                            onClick={() => setModal({ kind: "markJoined", joining })}
                          >
                            Mark Joined
                          </button>
                        ) : null
                      ) : null}
                      {joining.status === "AWAITING_JOINING" ? (
                        <button
                          type="button"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-input text-[var(--issm-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]"
                          title="Edit"
                          aria-label="Edit Details"
                          onClick={() => setModal({ kind: "edit", joining })}
                        >
                          <Pencil className="h-4 w-4" aria-hidden />
                        </button>
                      ) : null}
                      {(joining.status === "AWAITING_JOINING" && canFinalize) ||
                      ((joining.status === "JOINED" || joining.status === "NOT_JOINED") &&
                        canCorrect) ? (
                        <PlacementMoreMenu
                          label={`More actions for ${joining.full_name || "joining"}`}
                        >
                          {joining.status === "AWAITING_JOINING" && canFinalize ? (
                            <button
                              type="button"
                              className={PLACEMENT_ROW_ACTION}
                              onClick={() => openMarkNotJoined(joining)}
                            >
                              Mark Not Joined
                            </button>
                          ) : null}
                          {(joining.status === "JOINED" || joining.status === "NOT_JOINED") &&
                          canCorrect ? (
                            <button
                              type="button"
                              className={PLACEMENT_ROW_ACTION}
                              onClick={() => openCorrect(joining)}
                            >
                              Correct
                            </button>
                          ) : null}
                        </PlacementMoreMenu>
                      ) : null}
                    </div>
                  </td>
                </>
              );
            }}
          />
        </div>
      ) : null}

      {modal?.kind === "create" ? (
        <PlacementModal
          title="Add joining record"
          description="Select an eligible ACCEPTED offer. The record starts as Awaiting Joining."
          size="md"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={createAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Eligible ACCEPTED offer
              <select name="offerId" className={PLACEMENT_FILTER_SELECT} required defaultValue="">
                <option value="" disabled>
                  Select offer
                </option>
                {eligibleOffers.map((offer) => (
                  <option key={offer.offerId} value={offer.offerId}>
                    {offer.registerNumber} · {offer.fullName}
                    {offer.offeredRole ? ` · ${offer.offeredRole}` : ""}
                    {offer.expectedJoiningDate
                      ? ` · expected ${formatDate(offer.expectedJoiningDate)}`
                      : ""}
                  </option>
                ))}
              </select>
            </label>
            {eligibleOffers.length === 0 ? (
              <p className="text-sm text-[var(--issm-muted)]">
                No eligible ACCEPTED offers remain for this drive.
              </p>
            ) : null}
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                disabled={createPending || eligibleOffers.length === 0}
               loading={createPending} loadingLabel="Creating…">
                Create
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "edit" ? (
        <PlacementModal
          title="Edit joining details"
          description={`${modal.joining.register_number ?? ""} · ${modal.joining.full_name ?? ""}`}
          size="md"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={editAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="joiningId" value={modal.joining.id} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Employee ID
              <Input
                name="employeeId"
                defaultValue={modal.joining.employee_id ?? ""}
                maxLength={160}
                className="h-9"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Joining reference
              <Input
                name="joiningReference"
                defaultValue={modal.joining.joining_reference ?? ""}
                maxLength={500}
                className="h-9"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Remarks
              <textarea
                name="remarks"
                defaultValue={modal.joining.remarks ?? ""}
                maxLength={4000}
                rows={3}
                className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm text-[var(--issm-navy)]"
              />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={editPending} loading={editPending} loadingLabel="Saving…">
                Save
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "markJoined" && canFinalize ? (
        <PlacementModal
          title="Mark Joined"
          description="Finalizes this joining outcome. Update employee ID or reference via Edit Details first if needed."
          size="md"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={joinedAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="joiningId" value={modal.joining.id} />
            <dl className="grid gap-2 text-sm text-[var(--issm-navy)]">
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Student</dt>
                <dd>
                  {modal.joining.register_number ?? "—"} · {modal.joining.full_name ?? "Student"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Expected joining</dt>
                <dd>{formatDate(modal.joining.expected_joining_date)}</dd>
              </div>
            </dl>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Actual joining date
              <Input
                name="actualJoiningDate"
                type="date"
                required
                className="h-9"
                defaultValue={
                  modal.joining.expected_joining_date &&
                  modal.joining.expected_joining_date.length >= 10
                    ? modal.joining.expected_joining_date.slice(0, 10)
                    : ""
                }
              />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={joinedPending} loading={joinedPending} loadingLabel="Finalizing…">
                Mark Joined
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "markNotJoined" && canFinalize ? (
        <PlacementModal
          title="Mark Not Joined"
          description="Finalizes this joining outcome without an actual joining date."
          size="md"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={notJoinedAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="joiningId" value={modal.joining.id} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Reason
              <select
                name="notJoinedReason"
                className={PLACEMENT_FILTER_SELECT}
                required
                value={notJoinedReason}
                onChange={(event) =>
                  setNotJoinedReason(event.target.value as PlacementNotJoinedReason | "")
                }
              >
                <option value="" disabled>
                  Select reason
                </option>
                {PLACEMENT_NOT_JOINED_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {PLACEMENT_NOT_JOINED_REASON_LABELS[reason]}
                  </option>
                ))}
              </select>
            </label>
            {notJoinedReason === "OTHER" ? (
              <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
                Explanation
                <textarea
                  name="notJoinedReasonText"
                  required
                  maxLength={1000}
                  rows={3}
                  className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm text-[var(--issm-navy)]"
                />
              </label>
            ) : null}
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={notJoinedPending || !notJoinedReason} loading={notJoinedPending} loadingLabel="Finalizing…">
                Mark Not Joined
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "correct" && canCorrect ? (
        <PlacementModal
          title="Correct joining outcome"
          description={`${modal.joining.register_number ?? ""} · ${modal.joining.full_name ?? ""}`}
          size="lg"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={correctAction} className="space-y-4">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="joiningId" value={modal.joining.id} />
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Corrected status
              <select
                name="status"
                className={PLACEMENT_FILTER_SELECT}
                required
                value={correctStatus}
                onChange={(event) =>
                  setCorrectStatus(event.target.value as "JOINED" | "NOT_JOINED")
                }
              >
                <option value="JOINED">Joined</option>
                <option value="NOT_JOINED">Not Joined</option>
              </select>
            </label>
            {correctStatus === "JOINED" ? (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
                  Actual joining date
                  <Input
                    name="actualJoiningDate"
                    type="date"
                    required
                    className="h-9"
                    defaultValue={
                      modal.joining.actual_joining_date
                        ? formatDate(modal.joining.actual_joining_date)
                        : ""
                    }
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
                  Employee ID
                  <Input
                    name="employeeId"
                    defaultValue={modal.joining.employee_id ?? ""}
                    maxLength={160}
                    className="h-9"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
                  Joining reference
                  <Input
                    name="joiningReference"
                    defaultValue={modal.joining.joining_reference ?? ""}
                    maxLength={500}
                    className="h-9"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
                  Remarks
                  <textarea
                    name="remarks"
                    defaultValue={modal.joining.remarks ?? ""}
                    maxLength={4000}
                    rows={2}
                    className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm text-[var(--issm-navy)]"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
                  Reason
                  <select
                    name="notJoinedReason"
                    className={PLACEMENT_FILTER_SELECT}
                    required
                    value={correctNotJoinedReason}
                    onChange={(event) =>
                      setCorrectNotJoinedReason(
                        event.target.value as PlacementNotJoinedReason | "",
                      )
                    }
                  >
                    <option value="" disabled>
                      Select reason
                    </option>
                    {PLACEMENT_NOT_JOINED_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {PLACEMENT_NOT_JOINED_REASON_LABELS[reason]}
                      </option>
                    ))}
                  </select>
                </label>
                {correctNotJoinedReason === "OTHER" ? (
                  <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
                    Explanation
                    <textarea
                      name="notJoinedReasonText"
                      required
                      maxLength={1000}
                      rows={3}
                      defaultValue={modal.joining.not_joined_reason_text ?? ""}
                      className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2 text-sm text-[var(--issm-navy)]"
                    />
                  </label>
                ) : null}
              </>
            )}
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Correction reason
              <Input name="reason" required maxLength={500} className="h-9" />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={correctPending} loading={correctPending} loadingLabel="Saving…">
                Save correction
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "details" ? (
        <PlacementModal
          title="Joining details"
          description={`${modal.joining.register_number ?? ""} · ${modal.joining.full_name ?? ""}`}
          size="md"
          onClose={() => setModal(null)}
        >
          <dl className="grid gap-3 text-sm text-[var(--issm-navy)]">
            <div>
              <dt className="text-xs text-[var(--issm-muted)]">Status</dt>
              <dd>
                <PlacementJoiningStatusBadge status={modal.joining.status} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--issm-muted)]">Expected joining</dt>
              <dd>{formatDate(modal.joining.expected_joining_date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--issm-muted)]">Actual joining</dt>
              <dd>
                {modal.joining.status === "JOINED"
                  ? formatDate(modal.joining.actual_joining_date)
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--issm-muted)]">Employee ID</dt>
              <dd>{modal.joining.employee_id || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--issm-muted)]">Joining reference</dt>
              <dd>{modal.joining.joining_reference || "—"}</dd>
            </div>
            {modal.joining.status === "NOT_JOINED" ? (
              <>
                <div>
                  <dt className="text-xs text-[var(--issm-muted)]">Not Joined reason</dt>
                  <dd>
                    {modal.joining.not_joined_reason
                      ? PLACEMENT_NOT_JOINED_REASON_LABELS[modal.joining.not_joined_reason]
                      : "—"}
                  </dd>
                </div>
                {modal.joining.not_joined_reason_text ? (
                  <div>
                    <dt className="text-xs text-[var(--issm-muted)]">Explanation</dt>
                    <dd>{modal.joining.not_joined_reason_text}</dd>
                  </div>
                ) : null}
              </>
            ) : null}
            {modal.joining.remarks ? (
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Remarks</dt>
                <dd>{modal.joining.remarks}</dd>
              </div>
            ) : null}
          </dl>
          <PlacementModalFooter>
            <Button type="button" variant="outline" size="compact" onClick={() => setModal(null)}>
              Close
            </Button>
          </PlacementModalFooter>
        </PlacementModal>
      ) : null}
    </div>
  );
}
