"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { Input } from "@/components/ui/input";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
  PLACEMENT_MODAL_DESTRUCTIVE_BUTTON,
} from "@/components/placement/placement-modal";
import {
  Card,
  CardHeader,
} from "@/components/ui/card";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSectionHeading,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import {
  PlacementFinalSelectionResultBadge,
  PlacementFinalSelectionStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
} from "@/components/placement/placement-table";
import {
  emptyBulkSave,
  explicitFinalStudentIds,
  formatBulkSave,
  recordBulkSave,
  staffRoundResult,
} from "@/lib/placement/hiring-flow";
import { offersBoardHref } from "@/lib/placement/offers-joining-display";
import {
  correctPlacementFinalSelectionResultAction,
  deletePlacementFinalSelectionResultAction,
  transitionPlacementFinalSelectionAction,
  upsertPlacementFinalSelectionResultAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_FINAL_SELECTION_RESULT_STATUSES,
  PLACEMENT_FINAL_SELECTION_RESULT_STATUS_LABELS,
  type PlacementFinalSelection,
  type PlacementFinalSelectionPoolItem,
  type PlacementFinalSelectionResult,
  type PlacementFinalSelectionResultStatus,
  type PlacementOfferStatus,
  type PlacementSelectionStageStatus,
} from "@/types/placement";
import { cn } from "@/lib/utils";

function clearedOfferStatusLabel(
  published: boolean,
  offerStatus: PlacementOfferStatus | undefined,
): string {
  if (!published) return "Draft Cleared (prep)";
  if (!offerStatus) return "Awaiting Offer";
  switch (offerStatus) {
    case "DRAFT":
      return "Draft";
    case "READY_TO_PUBLISH":
      return "Ready to publish";
    case "PUBLISHED":
      return "Issued";
    case "ACCEPTED":
      return "Accepted";
    case "DECLINED":
      return "Declined";
    case "WITHDRAWN":
      return "Withdrawn";
    case "EXPIRED":
      return "Expired";
    default:
      return "—";
  }
}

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

type UiResultStatus = PlacementFinalSelectionResultStatus | "NOT_DECIDED";

type ModalKind =
  | null
  | {
      kind: "set" | "edit" | "correct";
      studentId: string;
      registerNumber: string;
      fullName: string;
      resultId?: string | null;
      status?: PlacementFinalSelectionResultStatus | null;
      selectedRole?: string | null;
      selectedLocation?: string | null;
      selectionDate?: string | null;
      remarks?: string | null;
    }
  | {
      kind: "remove";
      resultId: string;
      registerNumber: string;
      fullName: string;
    };

const FILTER_OPTIONS: Array<{ value: "ALL" | UiResultStatus; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "SELECTED", label: "Cleared" },
  { value: "NOT_SELECTED", label: "Not Cleared" },
  { value: "NOT_DECIDED", label: "Pending" },
  { value: "WAITLISTED", label: "Waitlisted" },
  { value: "WITHDRAWN", label: "Withdrawn" },
];

function isPublishedLifecycle(status: string | null | undefined) {
  return status === "PUBLISHED" || status === "CLOSED";
}

function terminalAllowsPublish(_status: PlacementSelectionStageStatus | null) {
  return true;
}

export function FinalSelectionWorkspace({
  drive,
  driveId,
  header,
  pool,
  results,
  terminalStageStatus,
  terminalStageName,
  canPublish,
  canCorrect,
  configured,
  loadError,
  offerStatusByResultId = {},
}: {
  drive: Record<string, unknown>;
  driveId: string;
  header: PlacementFinalSelection | null;
  pool: PlacementFinalSelectionPoolItem[];
  results: PlacementFinalSelectionResult[];
  terminalStageStatus: PlacementSelectionStageStatus | null;
  terminalStageName: string | null;
  canPublish: boolean;
  canCorrect: boolean;
  configured: boolean;
  loadError?: string;
  offerStatusByResultId?: Record<string, PlacementOfferStatus>;
}) {
  const driveRole = String(drive.job_role ?? "");
  const driveLocation = String(drive.job_location ?? "");
  const resultsByStudent = useMemo(() => {
    const map = new Map<string, PlacementFinalSelectionResult>();
    for (const row of results) map.set(row.student_id, row);
    return map;
  }, [results]);
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ALL" | UiResultStatus>("ALL");
  const [modal, setModal] = useState<ModalKind>(null);

  const [upsertResult, upsertAction, upsertPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      upsertPlacementFinalSelectionResultAction(formData),
    null,
  );
  const [deleteResult, deleteAction, deletePending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      deletePlacementFinalSelectionResultAction(formData),
    null,
  );
  const [correctResult, correctAction, correctPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      correctPlacementFinalSelectionResultAction(formData),
    null,
  );
  const [transitionResult, transitionAction, transitionPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      transitionPlacementFinalSelectionAction(formData),
    null,
  );

  const handleMutationSuccess = (message: string) => {
    setNotice(message);
    setModal(null);
  };

  const counts = useMemo(() => {
    const selected = pool.filter((row) => row.result_status === "SELECTED").length;
    const waitlisted = pool.filter((row) => row.result_status === "WAITLISTED").length;
    const notSelected = pool.filter((row) => row.result_status === "NOT_SELECTED").length;
    const withdrawn = pool.filter((row) => row.result_status === "WITHDRAWN").length;
    const dispositioned = pool.filter((row) => row.result_status != null).length;
    const unresolved = pool.length - dispositioned;
    return {
      pool: pool.length,
      selected,
      waitlisted,
      notSelected,
      withdrawn,
      dispositioned,
      unresolved,
    };
  }, [pool]);

  const statusRows = useMemo(
    () =>
      statusFilter === "ALL"
        ? pool
        : pool.filter((row) => (row.result_status ?? "NOT_DECIDED") === statusFilter),
    [pool, statusFilter],
  );
  const columns = useMemo<IssmDataTableColumn<PlacementFinalSelectionPoolItem>[]>(
    () => [
      { key: "select", label: "Select", sortable: false, getValue: () => "" },
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.register_number} ${row.full_name}`,
      },
      { key: "campus", label: "Campus", getValue: (row) => row.campus ?? "" },
      { key: "specialization", label: "Specialization", getValue: (row) => row.specialization ?? "" },
      {
        key: "attendance",
        label: "Attendance",
        getValue: (row) => (row.attendance_status === "PRESENT" ? "Present" : ""),
      },
      { key: "latest_stage", label: "Latest Stage", getValue: (row) => row.latest_round_name ?? "" },
      {
        key: "latest_stage_result",
        label: "Latest Stage Result",
        getValue: (row) => staffRoundResult(row.latest_round_decision) ?? "",
      },
      {
        key: "final_result",
        label: "Final Result",
        getValue: (row) => row.result_status ?? "NOT_DECIDED",
      },
      { key: "offer_status", label: "Offer Status", sortable: false, getValue: () => "" },
      { key: "role", label: "Role", sortable: false, getValue: () => "" },
      { key: "location", label: "Location", sortable: false, getValue: () => "" },
      { key: "selection_date", label: "Selection Date", sortable: false, getValue: () => "" },
      { key: "action", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  const headerStatus = header?.status ?? null;
  const unpublished = headerStatus === "DRAFT" || headerStatus === "RESULTS_DRAFT";
  const published = isPublishedLifecycle(headerStatus);
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [bulkPending, setBulkPending] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkOk, setBulkOk] = useState(true);
  const readyToPublish =
    Boolean(header) &&
    headerStatus === "RESULTS_DRAFT" &&
    counts.dispositioned > 0 &&
    terminalAllowsPublish(terminalStageStatus);

  async function markFinal(status: "SELECTED" | "NOT_SELECTED") {
    if (!header || bulkPending) return;
    const targets = explicitFinalStudentIds(
      checkedIds,
      pool.map((row) => row.student_id),
    );
    if (targets.length === 0) return;
    const accepted = await ask("UPDATE", {
      title: status === "SELECTED" ? "Mark selected students?" : "Mark students as not selected?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    setBulkPending(true);
    setBulkNotice(null);
    let tally = emptyBulkSave();
    for (const studentId of targets) {
      const current = pool.find((row) => row.student_id === studentId);
      if (current?.result_status === status) continue;
      const body = new FormData();
      body.set("driveId", driveId);
      body.set("finalSelectionId", header.id);
      body.set("studentId", studentId);
      body.set("status", status);
      const result = await upsertPlacementFinalSelectionResultAction(body);
      tally = recordBulkSave(tally, result.ok);
    }
    setBulkPending(false);
    setBulkOk(tally.failed === 0);
    setBulkNotice(formatBulkSave(tally));
    report(
      { ok: tally.failed === 0, message: formatBulkSave(tally) },
      { partial: tally.saved > 0 && tally.failed > 0, error: "Unable to save the final result. Please try again." },
    );
    if (tally.saved > 0) router.refresh();
  }

  if (!configured) {
    return (
      <PlacementEmptyState
        title="Database is not configured"
        description="Final Selection cannot load without a configured Placement database."
      />
    );
  }

  if (loadError) {
    return (
      <PlacementEmptyState title="Unable to load final result" description={loadError} />
    );
  }

  return (
    <div className="space-y-5">
      <MutationSuccessWatcher result={upsertResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={deleteResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={correctResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={transitionResult} onSuccess={handleMutationSuccess} />

      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[var(--issm-navy)]">Final result</h2>
        <p className="text-sm text-[var(--issm-muted)]">
          Cleared, Not Cleared, or Pending.
        </p>
      </div>

      {notice ? <PlacementFeedback ok message={notice} /> : null}
      {bulkNotice ? <PlacementFeedback ok={bulkOk} message={bulkNotice} /> : null}
      {upsertResult && !upsertResult.ok ? (
        <PlacementFeedback ok={false} message={upsertResult.message} />
      ) : null}
      {deleteResult && !deleteResult.ok ? (
        <PlacementFeedback ok={false} message={deleteResult.message} />
      ) : null}
      {correctResult && !correctResult.ok ? (
        <PlacementFeedback ok={false} message={correctResult.message} />
      ) : null}
      {transitionResult && !transitionResult.ok ? (
        <PlacementFeedback ok={false} message={transitionResult.message} />
      ) : null}

      {!header ? (
        <PlacementEmptyState
          title="Final result could not be opened"
          description="Present students are recorded here as Cleared, Not Cleared, or Pending."
          actionHint={
            terminalStageName
              ? `Latest stage: ${terminalStageName}`
              : "No stages are configured. Final result can still be recorded."
          }
        />
      ) : null}

      {header ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <PlacementFinalSelectionStatusBadge status={header.status} />
            {header.status === "DRAFT" ? (
              <form data-issm-confirm="save" action={transitionAction}>
                <input type="hidden" name="driveId" value={driveId} />
                <input type="hidden" name="id" value={header.id} />
                <input type="hidden" name="expectedStatus" value="DRAFT" />
                <input type="hidden" name="nextStatus" value="RESULTS_DRAFT" />
                <Button type="submit" size="compact" variant="outline" disabled={transitionPending}>
                  Open results draft
                </Button>
              </form>
            ) : null}
          </div>

          <PlacementSummaryStats
            items={[
              { label: "Present", value: counts.pool },
              { label: "Cleared", value: counts.selected },
              { label: "Not Cleared", value: counts.notSelected },
              { label: "Pending", value: counts.unresolved },
            ]}
          />

          <p className="text-sm text-[var(--issm-navy)]">
            Marked{" "}
            <span className="font-semibold">
              {counts.dispositioned} of {counts.pool}
            </span>
            . Pending students stay pending until they are marked.
          </p>

          {counts.pool === 0 ? (
            <PlacementEmptyState
              title="No present students"
              description="Students marked present on this drive appear here."
              actionHint={
                terminalStageName
                  ? `Latest stage: ${terminalStageName}`
                  : "No stages are configured. Final result can still be recorded."
              }
            />
          ) : null}

          <Card>
            <CardHeader className="space-y-3">
              <PlacementSectionHeading
                title="Publication readiness"
                description="Publish the results that were explicitly marked. Pending students stay pending."
              />
              <div className="space-y-1 text-sm text-[var(--issm-navy)]">
                <p>
                  {counts.pool} candidates in final pool · {counts.dispositioned} results completed ·{" "}
                  {counts.unresolved} unresolved
                </p>
                {counts.unresolved > 0 ? (
                  <p className="text-[var(--issm-muted)]">
                    Pending students stay pending. Publishing does not mark them Not Cleared.
                  </p>
                ) : null}
                {readyToPublish && canPublish ? (
                  <p className="font-medium text-[var(--issm-green)]">Ready to publish</p>
                ) : null}
                {readyToPublish && !canPublish ? (
                  <div
                    className="rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-[var(--issm-navy)]"
                    role="status"
                  >
                    All candidate outcomes are complete. Final publication must be completed by the
                    Placement Head.
                  </div>
                ) : null}
                {header.status === "PUBLISHED" ? (
                  <p className="font-medium text-[var(--issm-navy)]">
                    Results published. Students can now see their own result.
                  </p>
                ) : null}
                {header.status === "CLOSED" ? (
                  <p className="font-medium text-[var(--issm-navy)]">
                    Final Selection is closed. Students continue to see their published outcome.
                    Closing does not complete the Placement drive.
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {readyToPublish && canPublish ? (
                  <PlacementConfirmActionButton
                    label="Publish Final Selection"
                    title="Publish Final Selection?"
                    message="Publishing makes these final outcomes visible to students."
                    fields={{
                      driveId,
                      id: header.id,
                      expectedStatus: "RESULTS_DRAFT",
                      nextStatus: "PUBLISHED",
                    }}
                    action={transitionPlacementFinalSelectionAction}
                    submitLabel="Publish"
                    triggerVariant="default"
                  />
                ) : null}
                {header.status === "PUBLISHED" && canPublish ? (
                  <PlacementConfirmActionButton
                    label="Close Final Selection"
                    title="Close Final Selection?"
                    message="Closing Final Selection locks normal result operations. Students will continue to see their published final outcome. This does not complete the Placement drive."
                    fields={{
                      driveId,
                      id: header.id,
                      expectedStatus: "PUBLISHED",
                      nextStatus: "CLOSED",
                    }}
                    action={transitionPlacementFinalSelectionAction}
                    submitLabel="Close"
                    triggerVariant="outline"
                  />
                ) : null}
              </div>
            </CardHeader>
          </Card>

          {unpublished ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="compact"
                disabled={bulkPending || checkedIds.length === 0}
                onClick={() => markFinal("SELECTED")}
              >
                Mark Cleared
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={bulkPending || checkedIds.length === 0}
                onClick={() => markFinal("NOT_SELECTED")}
              >
                Mark Not Cleared
              </Button>
            </div>
          ) : null}

          <div className="academic-filter-row flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="flex w-full flex-col gap-1 text-xs font-medium text-[var(--issm-muted)] sm:w-48">
              Status
              <select
                className={PLACEMENT_FILTER_SELECT}
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as "ALL" | UiResultStatus)
                }
              >
                {FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {counts.pool > 0 ? (
            <div className="issm-placements-directory">
              <IssmDataTable
                tableId="placement-final-selection"
                rows={statusRows}
                columns={columns}
                getRowKey={(row) => row.student_id}
                emptyMessage="No candidates match"
                searchPlaceholder="Register number or student name"
                tableClassName="min-w-[960px]"
                renderRow={(row) => {
                  const uiStatus: UiResultStatus = row.result_status ?? "NOT_DECIDED";
                  const resultRow = resultsByStudent.get(row.student_id);
                  const effectiveRole = resultRow?.selected_role?.trim() || driveRole || "—";
                  const effectiveLocation =
                    resultRow?.selected_location?.trim() || driveLocation || "—";
                  const selectionDate = resultRow?.selection_date ?? "—";
                  return (
                    <>
                      <td className={PLACEMENT_TD}>
                        <input
                          type="checkbox"
                          checked={checkedIds.includes(row.student_id)}
                          onChange={(event) =>
                            setCheckedIds((current) =>
                              event.target.checked
                                ? [...current, row.student_id]
                                : current.filter((id) => id !== row.student_id),
                            )
                          }
                          aria-label={`Select ${row.full_name || "student"}`}
                        />
                      </td>
                      <td className={PLACEMENT_TD}>
                        <div>{row.full_name || "Name unavailable"}</div>
                        <div className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</div>
                      </td>
                      <td className={PLACEMENT_TD}>{row.campus || "—"}</td>
                      <td className={PLACEMENT_TD}>{row.specialization || "—"}</td>
                      <td className={PLACEMENT_TD}>
                        {row.attendance_status === "PRESENT" ? "Present" : "—"}
                      </td>
                      <td className={PLACEMENT_TD}>{row.latest_round_name || "—"}</td>
                      <td className={PLACEMENT_TD}>
                        {staffRoundResult(row.latest_round_decision) ?? "—"}
                      </td>
                      <td className={PLACEMENT_TD}>
                        <PlacementFinalSelectionResultBadge status={uiStatus} />
                      </td>
                      <td className={PLACEMENT_TD}>
                        {uiStatus === "SELECTED"
                          ? clearedOfferStatusLabel(
                              published,
                              row.result_id
                                ? offerStatusByResultId[row.result_id]
                                : undefined,
                            )
                          : "—"}
                      </td>
                      <td className={PLACEMENT_TD}>{effectiveRole}</td>
                      <td className={PLACEMENT_TD}>{effectiveLocation}</td>
                      <td className={PLACEMENT_TD}>{selectionDate}</td>
                      <td className={cn(PLACEMENT_TD, PLACEMENT_ROW_ACTIONS_CELL)}>
                        {published && uiStatus === "SELECTED" && row.result_id ? (
                          <a
                            href={offersBoardHref(row.result_id)}
                            className={PLACEMENT_ROW_ACTION}
                          >
                            Manage Offer
                          </a>
                        ) : null}
                        {unpublished && uiStatus === "NOT_DECIDED" ? (
                          <button
                            type="button"
                            className={PLACEMENT_ROW_ACTION}
                            onClick={() =>
                              setModal({
                                kind: "set",
                                studentId: row.student_id,
                                registerNumber: row.register_number,
                                fullName: row.full_name,
                              })
                            }
                          >
                            Set Result
                          </button>
                        ) : null}
                        {unpublished && uiStatus !== "NOT_DECIDED" && row.result_id ? (
                          <>
                            <button
                              type="button"
                              className={PLACEMENT_ROW_ACTION}
                              onClick={() =>
                                setModal({
                                  kind: "edit",
                                  studentId: row.student_id,
                                  registerNumber: row.register_number,
                                  fullName: row.full_name,
                                  resultId: row.result_id,
                                  status: row.result_status,
                                  selectedRole: resultRow?.selected_role ?? null,
                                  selectedLocation: resultRow?.selected_location ?? null,
                                  selectionDate: resultRow?.selection_date ?? null,
                                  remarks: resultRow?.remarks ?? null,
                                })
                              }
                            >
                              Edit Result
                            </button>
                            <PlacementMoreMenu
                              label={`More actions for ${row.full_name || "student"}`}
                            >
                              <button
                                type="button"
                                className={PLACEMENT_ROW_ACTION}
                                onClick={() =>
                                  setModal({
                                    kind: "remove",
                                    resultId: row.result_id!,
                                    registerNumber: row.register_number,
                                    fullName: row.full_name,
                                  })
                                }
                              >
                                Remove Result
                              </button>
                            </PlacementMoreMenu>
                          </>
                        ) : null}
                        {published && canCorrect && row.result_id ? (
                          <button
                            type="button"
                            className={PLACEMENT_ROW_ACTION}
                            onClick={() =>
                              setModal({
                                kind: "correct",
                                studentId: row.student_id,
                                registerNumber: row.register_number,
                                fullName: row.full_name,
                                resultId: row.result_id,
                                status: row.result_status,
                                selectedRole: resultRow?.selected_role ?? null,
                                selectedLocation: resultRow?.selected_location ?? null,
                                selectionDate: resultRow?.selection_date ?? null,
                              })
                            }
                          >
                            Correct Result
                          </button>
                        ) : null}
                      </td>
                    </>
                  );
                }}
              />
            </div>
          ) : null}
        </>
      ) : null}

      {(modal?.kind === "set" || modal?.kind === "edit") && header ? (
        <ResultModal
          mode={modal.kind}
          driveId={driveId}
          finalSelectionId={header.id}
          registerNumber={modal.registerNumber}
          fullName={modal.fullName}
          studentId={modal.studentId}
          initialStatus={modal.status ?? "SELECTED"}
          initialRole={modal.selectedRole ?? ""}
          initialLocation={modal.selectedLocation ?? ""}
          initialDate={modal.selectionDate ?? ""}
          initialRemarks={modal.remarks ?? ""}
          driveRole={driveRole}
          driveLocation={driveLocation}
          pending={upsertPending}
          fieldErrors={upsertResult?.ok === false ? upsertResult.fieldErrors : undefined}
          errorMessage={upsertResult?.ok === false ? upsertResult.message : undefined}
          action={upsertAction}
          onClose={() => setModal(null)}
        />
      ) : null}

      {modal?.kind === "correct" && header && modal.resultId ? (
        <CorrectModal
          driveId={driveId}
          resultId={modal.resultId}
          registerNumber={modal.registerNumber}
          fullName={modal.fullName}
          currentStatus={modal.status ?? "WAITLISTED"}
          initialRole={modal.selectedRole ?? ""}
          initialLocation={modal.selectedLocation ?? ""}
          initialDate={modal.selectionDate ?? ""}
          driveRole={driveRole}
          driveLocation={driveLocation}
          pending={correctPending}
          fieldErrors={correctResult?.ok === false ? correctResult.fieldErrors : undefined}
          errorMessage={correctResult?.ok === false ? correctResult.message : undefined}
          action={correctAction}
          onClose={() => setModal(null)}
        />
      ) : null}

      {modal?.kind === "remove" ? (
        <PlacementModal
          title="Remove Result?"
            description={`This will return ${modal.registerNumber} (${modal.fullName}) to "Pending".`}
          size="sm"
          onClose={() => setModal(null)}
        >
          <form data-issm-confirm="save" action={deleteAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="resultId" value={modal.resultId} />
            {deleteResult && !deleteResult.ok ? (
              <PlacementFeedback ok={false} message={deleteResult.message} />
            ) : null}
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                className={PLACEMENT_MODAL_DESTRUCTIVE_BUTTON}
                disabled={deletePending}
               loading={deletePending} loadingLabel="Removing…">
                Remove
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}
    </div>
  );
}

function ResultModal({
  mode,
  driveId,
  finalSelectionId,
  registerNumber,
  fullName,
  studentId,
  initialStatus,
  initialRole,
  initialLocation,
  initialDate,
  initialRemarks,
  driveRole,
  driveLocation,
  pending,
  fieldErrors,
  errorMessage,
  action,
  onClose,
}: {
  mode: "set" | "edit";
  driveId: string;
  finalSelectionId: string;
  registerNumber: string;
  fullName: string;
  studentId: string;
  initialStatus: PlacementFinalSelectionResultStatus;
  initialRole: string;
  initialLocation: string;
  initialDate: string;
  initialRemarks: string;
  driveRole: string;
  driveLocation: string;
  pending: boolean;
  fieldErrors?: Record<string, string>;
  errorMessage?: string;
  action: (payload: FormData) => void;
  onClose: () => void;
}) {
  return (
    <PlacementModal
      title={mode === "set" ? "Set Result" : "Edit Result"}
      description={`${registerNumber} · ${fullName}`}
      size="md"
      onClose={onClose}
    >
      <form data-issm-confirm="save" action={action} className="space-y-4 px-5 pb-5">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="finalSelectionId" value={finalSelectionId} />
        <input type="hidden" name="studentId" value={studentId} />
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Student</span>
          <Input value={`${registerNumber} — ${fullName}`} readOnly className="h-9 bg-[var(--issm-bg)]" />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Final Status</span>
          <select
            name="status"
            defaultValue={initialStatus}
            className={PLACEMENT_FILTER_SELECT}
            required
          >
            {PLACEMENT_FINAL_SELECTION_RESULT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {PLACEMENT_FINAL_SELECTION_RESULT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
          {fieldErrors?.status ? (
            <span className="text-xs text-[var(--issm-danger)]">{fieldErrors.status}</span>
          ) : null}
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Role Override</span>
          <Input
            name="selectedRole"
            defaultValue={initialRole}
            className="h-9"
            placeholder="Optional"
          />
          <span className="text-xs text-[var(--issm-muted)]">
            Optional — leave blank to use drive role: {driveRole || "—"}
          </span>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Location Override</span>
          <Input
            name="selectedLocation"
            defaultValue={initialLocation}
            className="h-9"
            placeholder="Optional"
          />
          <span className="text-xs text-[var(--issm-muted)]">
            Optional — leave blank to use drive location: {driveLocation || "—"}
          </span>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Selection Date</span>
          <Input name="selectionDate" type="date" defaultValue={initialDate} className="h-9" />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Staff Remarks</span>
          <textarea
            name="remarks"
            defaultValue={initialRemarks}
            rows={3}
            className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            placeholder="Optional — not visible to students"
          />
        </label>
        {errorMessage ? <PlacementFeedback ok={false} message={errorMessage} /> : null}
        <PlacementModalFooter>
          <Button type="button" variant="secondary" size="compact" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="compact" disabled={pending} loading={pending} loadingLabel="Saving…">
            Save Result
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}

function CorrectModal({
  driveId,
  resultId,
  registerNumber,
  fullName,
  currentStatus,
  initialRole,
  initialLocation,
  initialDate,
  driveRole,
  driveLocation,
  pending,
  fieldErrors,
  errorMessage,
  action,
  onClose,
}: {
  driveId: string;
  resultId: string;
  registerNumber: string;
  fullName: string;
  currentStatus: PlacementFinalSelectionResultStatus;
  initialRole: string;
  initialLocation: string;
  initialDate: string;
  driveRole: string;
  driveLocation: string;
  pending: boolean;
  fieldErrors?: Record<string, string>;
  errorMessage?: string;
  action: (payload: FormData) => void;
  onClose: () => void;
}) {
  return (
    <PlacementModal
      title="Correct Result"
      description={`${registerNumber} · ${fullName}`}
      size="md"
      onClose={onClose}
    >
      <form data-issm-confirm="save" action={action} className="space-y-4 px-5 pb-5">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="resultId" value={resultId} />
        <p className="text-sm text-[var(--issm-muted)]">
          Current status:{" "}
          <span className="font-medium text-[var(--issm-navy)]">
            {PLACEMENT_FINAL_SELECTION_RESULT_STATUS_LABELS[currentStatus]}
          </span>
          . This also covers waitlist conversion after publication.
        </p>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Corrected Status</span>
          <select
            name="status"
            defaultValue={currentStatus}
            className={PLACEMENT_FILTER_SELECT}
            required
          >
            {PLACEMENT_FINAL_SELECTION_RESULT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {PLACEMENT_FINAL_SELECTION_RESULT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Role Override</span>
          <Input
            name="selectedRole"
            defaultValue={initialRole}
            className="h-9"
            placeholder="Optional"
          />
          <span className="text-xs text-[var(--issm-muted)]">
            Optional — leave blank to use drive role: {driveRole || "—"}
          </span>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Location Override</span>
          <Input
            name="selectedLocation"
            defaultValue={initialLocation}
            className="h-9"
            placeholder="Optional"
          />
          <span className="text-xs text-[var(--issm-muted)]">
            Optional — leave blank to use drive location: {driveLocation || "—"}
          </span>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Selection Date</span>
          <Input
            name="selectionDate"
            type="date"
            defaultValue={initialDate}
            className="h-9"
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-[var(--issm-navy)]">Correction Reason</span>
          <textarea
            name="reason"
            rows={3}
            required
            className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            placeholder="Required"
          />
          {fieldErrors?.reason ? (
            <span className="text-xs text-[var(--issm-danger)]">{fieldErrors.reason}</span>
          ) : null}
        </label>
        {errorMessage ? <PlacementFeedback ok={false} message={errorMessage} /> : null}
        <PlacementModalFooter>
          <Button type="button" variant="secondary" size="compact" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="compact" disabled={pending} loading={pending} loadingLabel="Saving…">
            Save Correction
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}
