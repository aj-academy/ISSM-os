"use client";

import { useActionState, useDeferredValue, useEffect, useMemo, useState } from "react";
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
import {
  PlacementFinalSelectionResultBadge,
  PlacementFinalSelectionStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  PlacementTable,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
} from "@/components/placement/placement-table";
import {
  correctPlacementFinalSelectionResultAction,
  createOrGetPlacementFinalSelectionAction,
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
  type PlacementSelectionStageStatus,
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
  { value: "SELECTED", label: "Selected" },
  { value: "WAITLISTED", label: "Waitlisted" },
  { value: "NOT_SELECTED", label: "Not Selected" },
  { value: "WITHDRAWN", label: "Withdrawn" },
  { value: "NOT_DECIDED", label: "Not Decided" },
];

function isPublishedLifecycle(status: string | null | undefined) {
  return status === "PUBLISHED" || status === "CLOSED";
}

function terminalAllowsPrep(status: PlacementSelectionStageStatus | null) {
  return status === "RESULTS_DRAFT" || status === "RESULTS_PUBLISHED" || status === "CLOSED";
}

function terminalAllowsPublish(status: PlacementSelectionStageStatus | null) {
  return status === "RESULTS_PUBLISHED" || status === "CLOSED";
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
}) {
  const driveRole = String(drive.job_role ?? "");
  const driveLocation = String(drive.job_location ?? "");
  const resultsByStudent = useMemo(() => {
    const map = new Map<string, PlacementFinalSelectionResult>();
    for (const row of results) map.set(row.student_id, row);
    return map;
  }, [results]);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | UiResultStatus>("ALL");
  const [modal, setModal] = useState<ModalKind>(null);

  const [initResult, initAction, initPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createOrGetPlacementFinalSelectionAction(formData),
    null,
  );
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

  const deferredSearch = useDeferredValue(search);
  const filteredRows = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return pool.filter((row) => {
      const uiStatus: UiResultStatus = row.result_status ?? "NOT_DECIDED";
      if (statusFilter !== "ALL" && uiStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        row.register_number.toLowerCase().includes(q) ||
        row.full_name.toLowerCase().includes(q)
      );
    });
  }, [pool, deferredSearch, statusFilter]);

  const headerStatus = header?.status ?? null;
  const unpublished = headerStatus === "DRAFT" || headerStatus === "RESULTS_DRAFT";
  const published = isPublishedLifecycle(headerStatus);
  const readyToPublish =
    Boolean(header) &&
    headerStatus === "RESULTS_DRAFT" &&
    counts.pool > 0 &&
    counts.unresolved === 0 &&
    terminalAllowsPublish(terminalStageStatus);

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
      <Card>
        <CardHeader>
          <CardTitle>Final result</CardTitle>
          <CardDescription>{loadError}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <MutationSuccessWatcher result={initResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={upsertResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={deleteResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={correctResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={transitionResult} onSuccess={handleMutationSuccess} />

      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[var(--issm-navy)]">Final result</h2>
        <p className="text-sm text-[var(--issm-muted)]">
          Selected, waitlisted, not selected, or withdrawn.
        </p>
      </div>

      {notice ? <PlacementFeedback ok message={notice} /> : null}
      {initResult && !initResult.ok ? <PlacementFeedback ok={false} message={initResult.message} /> : null}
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
          title="Final Selection is not initialized"
          description={
            terminalAllowsPrep(terminalStageStatus)
              ? "Record each result, then Placement Head publishes."
              : "Final result can be prepared after the last hiring round has results."
          }
          actionHint={
            terminalStageName
              ? `Terminal stage: ${terminalStageName} (${terminalStageStatus ?? "none"})`
              : "No non-cancelled Selection Stage is available for this drive."
          }
        />
      ) : null}

      {!header && terminalAllowsPrep(terminalStageStatus) ? (
        <form action={initAction}>
          <input type="hidden" name="driveId" value={driveId} />
          <Button type="submit" size="compact" disabled={initPending}>
            {initPending ? "Initializing…" : "Initialize Final Selection"}
          </Button>
        </form>
      ) : null}

      {header ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <PlacementFinalSelectionStatusBadge status={header.status} />
            {header.status === "DRAFT" ? (
              <form action={transitionAction}>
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
              { label: "Final pool", value: counts.pool },
              { label: "Selected", value: counts.selected },
              { label: "Waitlisted", value: counts.waitlisted },
              { label: "Not selected", value: counts.notSelected },
              { label: "Withdrawn", value: counts.withdrawn },
              { label: "Unresolved", value: counts.unresolved },
            ]}
          />

          <p className="text-sm text-[var(--issm-navy)]">
            Dispositioned{" "}
            <span className="font-semibold">
              {counts.dispositioned} of {counts.pool}
            </span>{" "}
            candidates
            {counts.unresolved > 0
              ? ` — ${counts.unresolved} candidate${counts.unresolved === 1 ? "" : "s"} require a final outcome before publication.`
              : counts.pool > 0
                ? " — all candidates have a final outcome."
                : "."}
          </p>

          {counts.pool === 0 ? (
            <PlacementEmptyState
              title="No legitimate final-selection pool"
              description="Candidates must progress (PROGRESSED) on the terminal Selection Stage before they appear here."
              actionHint={
                terminalStageName
                  ? `Terminal stage: ${terminalStageName}`
                  : "Configure and complete Selection Stages first."
              }
            />
          ) : null}

          <Card>
            <CardHeader className="space-y-3">
              <PlacementSectionHeading
                title="Publication readiness"
                description="Publication requires 100% disposition and a published (or closed) terminal Selection Stage."
              />
              <div className="space-y-1 text-sm text-[var(--issm-navy)]">
                <p>
                  {counts.pool} candidates in final pool · {counts.dispositioned} results completed ·{" "}
                  {counts.unresolved} unresolved
                </p>
                {!terminalAllowsPublish(terminalStageStatus) ? (
                  <p className="text-[var(--issm-muted)]">
                    Final Selection cannot be published until the terminal Selection Stage results
                    are published.
                    {terminalStageName
                      ? ` Current terminal stage (${terminalStageName}): ${terminalStageStatus ?? "none"}.`
                      : null}
                  </p>
                ) : null}
                {counts.unresolved > 0 ? (
                  <p className="text-[var(--issm-muted)]">
                    Complete all candidate outcomes before publishing. Unresolved candidates are not
                    auto-assigned Not Selected.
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

          <div className="academic-filter-row flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]">
              Search
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Register number or student name"
                className="h-9"
              />
            </label>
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

          {filteredRows.length === 0 && counts.pool > 0 ? (
            <PlacementEmptyState
              title="No candidates match"
              description="Try a different register number, name, or status filter."
            />
          ) : null}

          {filteredRows.length > 0 ? (
            <PlacementTable minWidth={960}>
              <thead>
                <tr>
                  <th className={PLACEMENT_TH}>Register No.</th>
                  <th className={PLACEMENT_TH}>Student Name</th>
                  <th className={PLACEMENT_TH}>Final Status</th>
                  <th className={PLACEMENT_TH}>Role</th>
                  <th className={PLACEMENT_TH}>Location</th>
                  <th className={PLACEMENT_TH}>Selection Date</th>
                  <th className={cn(PLACEMENT_TH, "text-right")}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const uiStatus: UiResultStatus = row.result_status ?? "NOT_DECIDED";
                  const resultRow = resultsByStudent.get(row.student_id);
                  const effectiveRole = resultRow?.selected_role?.trim() || driveRole || "—";
                  const effectiveLocation =
                    resultRow?.selected_location?.trim() || driveLocation || "—";
                  const selectionDate = resultRow?.selection_date ?? "—";
                  return (
                    <tr key={row.candidate_id} className={PLACEMENT_TR_BODY}>
                      <td className={PLACEMENT_TD}>{row.register_number}</td>
                      <td className={PLACEMENT_TD}>{row.full_name}</td>
                      <td className={PLACEMENT_TD}>
                        <PlacementFinalSelectionResultBadge status={uiStatus} />
                      </td>
                      <td className={PLACEMENT_TD}>{effectiveRole}</td>
                      <td className={PLACEMENT_TD}>{effectiveLocation}</td>
                      <td className={PLACEMENT_TD}>{selectionDate}</td>
                      <td className={cn(PLACEMENT_TD, PLACEMENT_ROW_ACTIONS_CELL)}>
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
                    </tr>
                  );
                })}
              </tbody>
            </PlacementTable>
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
          description={`This will return ${modal.registerNumber} (${modal.fullName}) to "Not Decided".`}
          size="sm"
          onClose={() => setModal(null)}
        >
          <form action={deleteAction} className="space-y-4 px-5 pb-5">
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
              >
                {deletePending ? "Removing…" : "Remove"}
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
      <form action={action} className="space-y-4 px-5 pb-5">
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
          <Button type="submit" size="compact" disabled={pending}>
            {pending ? "Saving…" : "Save Result"}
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
      <form action={action} className="space-y-4 px-5 pb-5">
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
          <Button type="submit" size="compact" disabled={pending}>
            {pending ? "Saving…" : "Save Correction"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}
