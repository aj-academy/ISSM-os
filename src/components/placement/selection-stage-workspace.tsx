"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import {
  Card,
  CardContent,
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
import { PlacementSelectionStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementTable,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
  PLACEMENT_TH,
  PLACEMENT_TH_LAST,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import {
  ALLOWED_SELECTION_STAGE_TRANSITIONS,
  canEnterSelectionDecisions,
  canGenerateSelectionCandidates,
} from "@/lib/placement/selection-lifecycle";
import { cn } from "@/lib/utils";
import {
  bulkImportPlacementSelectionDecisionsAction,
  createPlacementSelectionStageAction,
  generatePlacementSelectionCandidatesAction,
  transitionPlacementSelectionStageAction,
  upsertPlacementSelectionDecisionAction,
  type PlacementActionResult,
  type PlacementSelectionImportActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS,
  PLACEMENT_SELECTION_CANDIDATE_SOURCES,
  PLACEMENT_SELECTION_DECISION_LABELS,
  PLACEMENT_SELECTION_DECISIONS,
  PLACEMENT_SELECTION_STAGE_MODE_LABELS,
  PLACEMENT_SELECTION_STAGE_MODES,
  PLACEMENT_SELECTION_STAGE_STATUS_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPES,
  selectionDecisionLabelForStage,
  type PlacementSelectionCandidate,
  type PlacementSelectionCandidateSource,
  type PlacementSelectionDecision,
  type PlacementSelectionStageListItem,
  type PlacementSelectionStageStatus,
} from "@/types/placement";

type DriveRow = Record<string, unknown>;

const CANDIDATE_SOURCE_HELP: Record<
  Exclude<PlacementSelectionCandidateSource, "COMPANY_SHORTLIST">,
  string
> = {
  REGISTERED: "Students who registered for this drive.",
  PRESENT: "Students marked present on the drive day.",
  ASSESSMENT_QUALIFIED: "Students qualified on a published assessment.",
  PREVIOUS_STAGE: "Students qualified on the previous hiring round.",
};

function FieldError({
  result,
  name,
}: {
  result: PlacementActionResult | null;
  name: string;
}) {
  if (!result || result.ok || !result.fieldErrors?.[name]) return null;
  return <p className="text-xs text-[var(--issm-danger)]">{result.fieldErrors[name]}</p>;
}

function formatGdGroup(code: string | null | undefined) {
  if (!code) return "—";
  const trimmed = code.trim();
  if (!trimmed) return "—";
  if (/^group\s+/i.test(trimmed)) return trimmed;
  return `Group ${trimmed}`;
}

function nextActionHint(status: PlacementSelectionStageStatus) {
  switch (status) {
    case "DRAFT":
      return "Open this stage when you are ready to generate candidates and enter decisions.";
    case "OPEN":
      return "Generate the candidate pool, enter decisions, then move to Results draft.";
    case "RESULTS_DRAFT":
      return "Review decisions, then publish results (Placement Head) or continue editing.";
    case "RESULTS_PUBLISHED":
      return "Close the stage when the round is finished, or cancel if it must be voided.";
    case "CLOSED":
      return "This stage is closed. No further transitions are available.";
    case "CANCELLED":
      return "This stage was cancelled. No further transitions are available.";
    default:
      return null;
  }
}

export function SelectionStageWorkspace({
  drive,
  stages,
  selectedStageId,
  candidates,
  decisions,
  configured,
  loadError,
  canPublish,
  publishedAssessments = [],
  studentOptions = [],
  timeZone: _timeZone,
  basePath = PLACEMENTS_DRIVES,
}: {
  drive: DriveRow;
  stages: PlacementSelectionStageListItem[];
  selectedStageId: string | null;
  candidates: PlacementSelectionCandidate[];
  decisions: PlacementSelectionDecision[];
  configured: boolean;
  loadError?: string;
  canPublish: boolean;
  publishedAssessments?: { id: string; name: string }[];
  studentOptions?: { id: string; name: string; registerNumber: string }[];
  timeZone: string | null;
  basePath?: string;
}) {
  const driveId = String(drive.id);
  const sortedStages = useMemo(
    () => [...stages].sort((a, b) => a.sequence_no - b.sequence_no),
    [stages],
  );
  const selected =
    sortedStages.find((row) => row.id === selectedStageId) ?? sortedStages[0] ?? null;

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [poolNotice, setPoolNotice] = useState<string | null>(null);
  const [decisionModal, setDecisionModal] = useState<
    { kind: "candidate"; studentId: string } | { kind: "manual" } | null
  >(null);
  const [nextStatusChoice, setNextStatusChoice] = useState<string>("");

  const selectedCandidate =
    decisionModal?.kind === "candidate"
      ? candidates.find((row) => row.student_id === decisionModal.studentId) ?? null
      : null;
  const existingDecision = selectedCandidate
    ? decisions.find((row) => row.student_id === selectedCandidate.student_id) ?? null
    : null;

  const decisionsByStudent = useMemo(() => {
    const map = new Map<string, PlacementSelectionDecision>();
    for (const row of decisions) {
      map.set(row.student_id, row);
    }
    return map;
  }, [decisions]);

  const [transitionResult, transitionAction, transitionPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      transitionPlacementSelectionStageAction(formData),
    null,
  );
  const [importResult, importAction, importPending] = useActionState(
    async (_prev: PlacementSelectionImportActionResult | null, formData: FormData) =>
      bulkImportPlacementSelectionDecisionsAction(formData),
    null,
  );

  const nextStatuses = selected
    ? ALLOWED_SELECTION_STAGE_TRANSITIONS[selected.status].filter((status) => {
        if (status === "RESULTS_PUBLISHED" && !canPublish) return false;
        return true;
      })
    : [];

  const effectiveNextStatus =
    nextStatusChoice && nextStatuses.includes(nextStatusChoice as PlacementSelectionStageStatus)
      ? nextStatusChoice
      : (nextStatuses[0] ?? "");
  const isCancelTransition = effectiveNextStatus === "CANCELLED";
  const canGenerate = selected ? canGenerateSelectionCandidates(selected.status) : false;
  const canDecide = selected ? canEnterSelectionDecisions(selected.status) : false;

  return (
    <div className="space-y-6">
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load selection stages</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {!configured ? (
        <PlacementEmptyState
          title="Database not configured"
          description="Selection stages cannot be loaded or created until the database is configured."
        />
      ) : null}

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <PlacementSectionHeading
              title="Hiring rounds"
              description="Stages for this drive, ordered by sequence. Open a stage to manage candidates and decisions."
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!configured}
              onClick={() => {
                setCreateNotice(null);
                setShowCreateForm(true);
              }}
            >
              Create hiring round
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {createNotice ? <PlacementFeedback ok message={createNotice} /> : null}

          {configured && sortedStages.length === 0 && !loadError ? (
            <PlacementEmptyState
              title="No selection stages yet"
              description="Create the first stage to start the shortlisting and selection pipeline for this drive."
              actionHint="Create a hiring round, then add students."
            />
          ) : null}

          {sortedStages.length > 0 ? (
            <ol className="flex flex-col gap-0 lg:flex-row lg:flex-wrap lg:items-stretch">
              {sortedStages.map((row, index) => {
                const isSelected = selected?.id === row.id;
                return (
                  <li
                    key={row.id}
                    className="flex flex-col lg:flex-row lg:items-stretch"
                  >
                    <div
                      className={cn(
                        "flex min-w-0 flex-1 flex-col gap-2 rounded-md border px-3 py-3",
                        isSelected
                          ? "border-[var(--issm-brand)] bg-[var(--issm-brand)]/5"
                          : "border-[var(--issm-line)] bg-[var(--issm-bg)]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
                          Step {row.sequence_no}
                        </p>
                        <PlacementSelectionStatusBadge status={row.status} />
                      </div>
                      <p className="text-sm font-semibold text-[var(--issm-navy)]">
                        {row.display_name}
                      </p>
                      <p className="text-xs text-[var(--issm-muted)]">
                        {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[row.stage_type]}
                      </p>
                      {isSelected ? (
                        <p className="text-xs text-[var(--issm-muted)]">
                          {candidates.length} candidate
                          {candidates.length === 1 ? "" : "s"}
                        </p>
                      ) : null}
                      <Button size="sm" variant="outline" className={PLACEMENT_ROW_ACTION} asChild>
                        <Link
                          href={`${basePath}/${driveId}/selection-stages?stageId=${row.id}`}
                        >
                          Open round
                        </Link>
                      </Button>
                    </div>
                    {index < sortedStages.length - 1 ? (
                      <div
                        className="flex items-center justify-center px-2 py-1 text-[var(--issm-muted)] lg:px-3"
                        aria-hidden
                      >
                        <span className="lg:hidden">↓</span>
                        <span className="hidden lg:inline">→</span>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          ) : null}
        </CardContent>
      </Card>

      {selected ? (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <CardTitle className="text-base">{selected.display_name}</CardTitle>
                  <CardDescription>
                    {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[selected.stage_type]} · sequence{" "}
                    {selected.sequence_no}
                    {selected.stage_mode
                      ? ` · ${PLACEMENT_SELECTION_STAGE_MODE_LABELS[selected.stage_mode]}`
                      : ""}
                    {selected.venue ? ` · ${selected.venue}` : ""}
                  </CardDescription>
                </div>
                <PlacementSelectionStatusBadge status={selected.status} />
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-3">
                <PlacementSectionHeading
                  title="Stage lifecycle"
                  description={
                    nextActionHint(selected.status) ??
                    `Current status: ${PLACEMENT_SELECTION_STAGE_STATUS_LABELS[selected.status]}`
                  }
                />
                {nextStatuses.length > 0 ? (
                  <p className="mt-2 text-sm font-medium text-[var(--issm-navy)]">
                    Next action: move to{" "}
                    {PLACEMENT_SELECTION_STAGE_STATUS_LABELS[
                      effectiveNextStatus as PlacementSelectionStageStatus
                    ] ?? effectiveNextStatus}
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-[var(--issm-muted)]">
                    No further status changes are available.
                  </p>
                )}
              </div>

              <form action={transitionAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <input type="hidden" name="driveId" value={driveId} />
                <input type="hidden" name="id" value={selected.id} />
                <input type="hidden" name="expectedStatus" value={selected.status} />
                <label className="grid gap-1 text-sm">
                  Next status
                  <select
                    name="nextStatus"
                    className="rounded-md border border-input bg-background px-3 py-2"
                    disabled={nextStatuses.length === 0}
                    value={effectiveNextStatus}
                    onChange={(event) => setNextStatusChoice(event.target.value)}
                  >
                    {nextStatuses.map((status) => (
                      <option key={status} value={status}>
                        {PLACEMENT_SELECTION_STAGE_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  {isCancelTransition
                    ? "Cancel reason (required)"
                    : "Reason (required to cancel)"}
                  <Input
                    name="reason"
                    maxLength={500}
                    placeholder={
                      isCancelTransition ? "Explain why this stage is cancelled" : undefined
                    }
                  />
                </label>
                <div className="flex items-end">
                  <Button
                    type="submit"
                    disabled={nextStatuses.length === 0 || transitionPending}
                    className={
                      isCancelTransition
                        ? "border border-[var(--issm-danger)] bg-[var(--issm-danger)]/10 text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/20"
                        : undefined
                    }
                    variant={isCancelTransition ? "outline" : "default"}
                  >
                    {transitionPending
                      ? "Updating…"
                      : isCancelTransition
                        ? "Cancel stage"
                        : "Apply status"}
                  </Button>
                </div>
              </form>

              {!canPublish ? (
                <p className="text-xs text-[var(--issm-muted)]">
                  Final publication to students requires Placement Head. You can prepare
                  results operationally; Results published is hidden from the next-status list
                  for your role.
                </p>
              ) : null}

              {transitionResult ? (
                <PlacementFeedback
                  ok={transitionResult.ok}
                  message={transitionResult.message}
                />
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <PlacementSectionHeading
                  title="Candidate pool"
                  description="Add students from an existing group, then record each decision."
                />
                <div className="flex flex-wrap gap-2">
                  {canDecide && candidates.length === 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setPoolNotice(null);
                        setDecisionModal({ kind: "manual" });
                      }}
                    >
                      Record decision
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canGenerate}
                    onClick={() => {
                      setPoolNotice(null);
                      setGenerateOpen(true);
                    }}
                  >
                    Add students
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {poolNotice ? <PlacementFeedback ok message={poolNotice} /> : null}

              {candidates.length === 0 ? (
                <PlacementEmptyState
                  title="No candidates yet"
                  description={
                    canGenerate
                      ? "Add registered students, present students, or students qualified from a published assessment or the previous round."
                      : "Open this stage (or move to Results draft) before generating candidates."
                  }
                />
              ) : (
                <PlacementTable minWidth={640}>
                  <thead>
                    <tr className={PLACEMENT_TR_HEAD}>
                      <th className={PLACEMENT_TH}>Name</th>
                      <th className={PLACEMENT_TH}>Register no.</th>
                      <th className={PLACEMENT_TH}>Source</th>
                      <th className={PLACEMENT_TH}>GD group</th>
                      <th className={PLACEMENT_TH}>Decision</th>
                      <th className={PLACEMENT_TH_LAST}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((row) => {
                      const decision = decisionsByStudent.get(row.student_id);
                      return (
                        <tr key={row.id} className={PLACEMENT_TR_BODY}>
                          <td className={PLACEMENT_TD}>
                            {row.student_profiles?.full_name ?? "—"}
                          </td>
                          <td className={PLACEMENT_TD}>
                            {row.student_profiles?.register_number ?? "—"}
                          </td>
                          <td className={PLACEMENT_TD}>
                            {PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS[row.source]}
                          </td>
                          <td className={PLACEMENT_TD}>{formatGdGroup(row.gd_group_code)}</td>
                          <td className={PLACEMENT_TD}>
                            {decision
                              ? selectionDecisionLabelForStage(
                                  selected.stage_type,
                                  decision.decision,
                                )
                              : "—"}
                          </td>
                          <td className={PLACEMENT_TD_LAST}>
                            <Button
                              size="sm"
                              variant="outline"
                              className={PLACEMENT_ROW_ACTION}
                              disabled={!canDecide}
                              onClick={() => {
                                setPoolNotice(null);
                                setDecisionModal({
                                  kind: "candidate",
                                  studentId: row.student_id,
                                });
                              }}
                            >
                              {decision ? "Edit decision" : "Set decision"}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </PlacementTable>
              )}

              {!canDecide ? (
                <p className="text-xs text-[var(--issm-muted)]">
                  Decisions can be entered only while the stage is Open or Results draft.
                </p>
              ) : null}
              <p className="text-xs text-[var(--issm-muted)]">
                Students marked Progressed (or Qualified for GD) can feed the next stage when
                you generate candidates with source &quot;Previous stage progressed&quot;.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <PlacementSectionHeading
                title="Bulk import"
                description="CSV columns: register_number, decision, gd_group_code, remarks"
              />
            </CardHeader>
            <CardContent>
              {!canDecide ? (
                <PlacementEmptyState
                  title="Import unavailable"
                  description="Bulk import is available while the stage is Open or Results draft."
                />
              ) : (
                <form action={importAction} className="grid gap-3">
                  <input type="hidden" name="driveId" value={driveId} />
                  <input type="hidden" name="stageId" value={selected.id} />
                  <textarea
                    name="csvText"
                    className="min-h-32 rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
                    placeholder={"register_number,decision,gd_group_code\n21CS001,PROGRESSED,A"}
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="allowCompanyShortlist" value="true" />
                    Allow company-shortlist create for unknown candidates
                  </label>
                  <Button type="submit" disabled={importPending}>
                    {importPending ? "Importing…" : "Import CSV"}
                  </Button>
                  {importResult && !importResult.ok ? (
                    <PlacementFeedback ok={false} message={importResult.message} />
                  ) : null}
                  {importResult?.ok ? (
                    <div className="space-y-3">
                      <PlacementFeedback ok message={importResult.message} />
                      <PlacementSummaryStats
                        items={[
                          { label: "Imported", value: importResult.imported },
                          { label: "Failed", value: importResult.failed },
                          {
                            label: "Error rows",
                            value: importResult.errors.length,
                          },
                        ]}
                      />
                      {importResult.errors.length > 0 ? (
                        <div className="space-y-1 rounded-md border border-[var(--issm-danger)]/30 bg-[var(--issm-danger)]/5 px-3 py-2">
                          <p className="text-xs font-medium text-[var(--issm-danger)]">
                            Row errors
                          </p>
                          {importResult.errors.map((err) => (
                            <p
                              key={`${err.row}-${err.message}`}
                              className="text-xs text-[var(--issm-danger)]"
                            >
                              Row {err.row}: {err.message}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </form>
              )}
            </CardContent>
          </Card>
        </>
      ) : configured && !loadError ? (
        <PlacementEmptyState
          title="No stage selected"
          description="Create a hiring round, then open it to record decisions."
        />
      ) : null}

      {showCreateForm ? (
        <CreateStageModal
          driveId={driveId}
          configured={configured}
          nextSequence={(sortedStages[sortedStages.length - 1]?.sequence_no ?? 0) + 1}
          onClose={() => setShowCreateForm(false)}
          onSuccess={(message) => {
            setCreateNotice(message);
            setShowCreateForm(false);
          }}
        />
      ) : null}

      {selected && generateOpen ? (
        <GenerateCandidatesModal
          driveId={driveId}
          stageId={selected.id}
          publishedAssessments={publishedAssessments}
          onClose={() => setGenerateOpen(false)}
          onSuccess={(message) => {
            setPoolNotice(message);
            setGenerateOpen(false);
          }}
        />
      ) : null}

      {selected && decisionModal ? (
        <DecisionModal
          driveId={driveId}
          stage={selected}
          candidate={selectedCandidate}
          existingDecision={existingDecision}
          manual={decisionModal.kind === "manual"}
          studentOptions={studentOptions}
          onClose={() => setDecisionModal(null)}
          onSuccess={(message) => {
            setPoolNotice(message);
            setDecisionModal(null);
          }}
        />
      ) : null}
    </div>
  );
}

function CreateStageModal({
  driveId,
  configured,
  nextSequence,
  onClose,
  onSuccess,
}: {
  driveId: string;
  configured: boolean;
  nextSequence: number;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementSelectionStageAction(formData),
    null,
  );

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title="Create hiring round"
      description="New stages start as Draft. Add them in the order students will move through."
      size="md"
      onClose={onClose}
    >
      <form action={formAction} className="grid gap-3">
        <input type="hidden" name="driveId" value={driveId} />
        <label className="grid gap-1 text-sm">
          Display name
          <Input name="displayName" required minLength={2} maxLength={160} />
          <FieldError result={result} name="displayName" />
        </label>
        <label className="grid gap-1 text-sm">
          Stage type
          <select
            name="stageType"
            className="rounded-md border border-input bg-background px-3 py-2"
            defaultValue="SHORTLIST"
          >
            {PLACEMENT_SELECTION_STAGE_TYPES.map((type) => (
              <option key={type} value={type}>
                {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Sequence
          <Input
            name="sequenceNo"
            type="number"
            min={1}
            required
            defaultValue={String(nextSequence)}
          />
          <FieldError result={result} name="sequenceNo" />
        </label>
        <label className="grid gap-1 text-sm">
          Mode (optional)
          <select
            name="stageMode"
            className="rounded-md border border-input bg-background px-3 py-2"
            defaultValue=""
          >
            <option value="">—</option>
            {PLACEMENT_SELECTION_STAGE_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {PLACEMENT_SELECTION_STAGE_MODE_LABELS[mode]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Scheduled at (optional)
          <Input name="scheduledAt" type="datetime-local" />
        </label>
        <label className="grid gap-1 text-sm">
          Venue (optional)
          <Input name="venue" maxLength={240} />
        </label>
        <label className="grid gap-1 text-sm">
          Instructions
          <textarea
            name="instructions"
            className="min-h-20 rounded-md border border-input bg-background px-3 py-2"
          />
        </label>
        {result && !result.ok ? (
          <PlacementFeedback ok={false} message={result.message} />
        ) : null}
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={!configured || pending}>
            {pending ? "Creating…" : "Create hiring round"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}

function GenerateCandidatesModal({
  driveId,
  stageId,
  publishedAssessments,
  onClose,
  onSuccess,
}: {
  driveId: string;
  stageId: string;
  publishedAssessments: { id: string; name: string }[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [source, setSource] = useState<
    Exclude<PlacementSelectionCandidateSource, "COMPANY_SHORTLIST">
  >("REGISTERED");
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      generatePlacementSelectionCandidatesAction(formData),
    null,
  );

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title="Add students"
      description="Copies an existing group into this round. It does not remove anyone."
      size="md"
      onClose={onClose}
    >
      <form action={formAction} className="grid gap-3">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="stageId" value={stageId} />
        <label className="grid gap-1 text-sm">
          Add
          <select
            name="source"
            className="rounded-md border border-input bg-background px-3 py-2"
            value={source}
            onChange={(event) =>
              setSource(
                event.target.value as Exclude<
                  PlacementSelectionCandidateSource,
                  "COMPANY_SHORTLIST"
                >,
              )
            }
          >
            {PLACEMENT_SELECTION_CANDIDATE_SOURCES.filter(
              (item) => item !== "COMPANY_SHORTLIST",
            ).map((item) => (
              <option key={item} value={item}>
                {PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS[item]}
              </option>
            ))}
          </select>
          <span className="text-xs text-[var(--issm-muted)]">{CANDIDATE_SOURCE_HELP[source]}</span>
        </label>
        {source === "ASSESSMENT_QUALIFIED" ? (
          <label className="grid gap-1 text-sm">
            Assessment
            {publishedAssessments.length === 0 ? (
              <span className="text-xs text-[var(--issm-muted)]">
                No published assessment is available yet.
              </span>
            ) : (
              <select
                name="sourceRefId"
                className="rounded-md border border-input bg-background px-3 py-2"
                defaultValue=""
                required
              >
                <option value="">Choose a published assessment</option>
                {publishedAssessments.map((assessment) => (
                  <option key={assessment.id} value={assessment.id}>
                    {assessment.name}
                  </option>
                ))}
              </select>
            )}
            <FieldError result={result} name="sourceRefId" />
          </label>
        ) : (
          <input type="hidden" name="sourceRefId" value="" />
        )}
        {result && !result.ok ? (
          <PlacementFeedback ok={false} message={result.message} />
        ) : null}
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add students"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}

function DecisionModal({
  driveId,
  stage,
  candidate,
  existingDecision,
  manual,
  studentOptions,
  onClose,
  onSuccess,
}: {
  driveId: string;
  stage: PlacementSelectionStageListItem;
  candidate: PlacementSelectionCandidate | null;
  existingDecision: PlacementSelectionDecision | null;
  manual: boolean;
  studentOptions: { id: string; name: string; registerNumber: string }[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      upsertPlacementSelectionDecisionAction(formData),
    null,
  );

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title={existingDecision ? "Edit decision" : "Set decision"}
      description={
        manual
          ? "Record a decision for a student outside the generated pool (company shortlist)."
          : `${candidate?.student_profiles?.full_name ?? "Candidate"} · ${
              candidate?.student_profiles?.register_number ?? "—"
            }`
      }
      size="md"
      onClose={onClose}
    >
      <form action={formAction} className="grid gap-3">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="stageId" value={stage.id} />
        {manual ? (
          <label className="grid gap-1 text-sm">
            Student
            {studentOptions.length === 0 ? (
              <span className="text-xs text-[var(--issm-muted)]">
                No named students are available for this drive yet.
              </span>
            ) : (
              <select
                name="studentId"
                required
                defaultValue=""
                className="rounded-md border border-input bg-background px-3 py-2"
              >
                <option value="">Choose a student</option>
                {studentOptions.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.name || "Student"}
                    {student.registerNumber ? ` · ${student.registerNumber}` : ""}
                  </option>
                ))}
              </select>
            )}
            <FieldError result={result} name="studentId" />
          </label>
        ) : (
          <input type="hidden" name="studentId" value={candidate?.student_id ?? ""} />
        )}
        <label className="grid gap-1 text-sm">
          Decision
          <select
            name="decision"
            className="rounded-md border border-input bg-background px-3 py-2"
            defaultValue={existingDecision?.decision ?? "PENDING"}
          >
            {PLACEMENT_SELECTION_DECISIONS.map((decision) => (
              <option key={decision} value={decision}>
                {selectionDecisionLabelForStage(stage.stage_type, decision)}
              </option>
            ))}
          </select>
        </label>
        {stage.stage_type === "GROUP_DISCUSSION" ? (
          <label className="grid gap-1 text-sm">
            GD group / batch
            <Input
              name="gdGroupCode"
              maxLength={40}
              defaultValue={candidate?.gd_group_code ?? ""}
              placeholder="e.g. A"
            />
          </label>
        ) : (
          <input type="hidden" name="gdGroupCode" value="" />
        )}
        <label className="grid gap-1 text-sm">
          Remarks (staff)
          <Input name="remarks" maxLength={1000} defaultValue={existingDecision?.remarks ?? ""} />
        </label>
        {existingDecision ? (
          <label className="grid gap-1 text-sm">
            Correction reason
            <Input name="reason" maxLength={500} />
            <span className="text-xs text-[var(--issm-muted)]">
              Required when changing an already recorded decision.
            </span>
            <FieldError result={result} name="reason" />
          </label>
        ) : null}
        {manual ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="ensureCompanyShortlist" value="true" />
            Allow create from company shortlist
          </label>
        ) : null}
        {existingDecision ? (
          <p className="text-xs text-[var(--issm-muted)]">
            Current:{" "}
            {selectionDecisionLabelForStage(stage.stage_type, existingDecision.decision)} (
            {PLACEMENT_SELECTION_DECISION_LABELS[existingDecision.decision]})
            {existingDecision.correction_reason
              ? ` · corrected: ${existingDecision.correction_reason}`
              : ""}
          </p>
        ) : null}
        {result && !result.ok ? (
          <PlacementFeedback ok={false} message={result.message} />
        ) : null}
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save decision"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}
