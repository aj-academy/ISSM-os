"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  REGISTERED: "Pull students who registered interest for this drive.",
  PRESENT: "Pull students marked present on attendance for this drive.",
  ASSESSMENT_QUALIFIED:
    "Pull students who qualified on a Phase 6 assessment. Provide that assessment id below.",
  PREVIOUS_STAGE:
    "Pull students marked Progressed / Qualified on the previous stage in this pipeline.",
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
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [generateSource, setGenerateSource] = useState<
    Exclude<PlacementSelectionCandidateSource, "COMPANY_SHORTLIST">
  >("REGISTERED");
  const [nextStatusChoice, setNextStatusChoice] = useState<string>("");

  const selectedCandidate =
    candidates.find((row) => row.student_id === selectedStudentId) ?? null;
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

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementSelectionStageAction(formData),
    null,
  );
  const [transitionResult, transitionAction, transitionPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      transitionPlacementSelectionStageAction(formData),
    null,
  );
  const [generateResult, generateAction, generatePending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      generatePlacementSelectionCandidatesAction(formData),
    null,
  );
  const [decisionResult, decisionAction, decisionPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      upsertPlacementSelectionDecisionAction(formData),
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
              title="Selection pipeline"
              description="Stages for this drive, ordered by sequence. Open a stage to manage candidates and decisions."
            />
            {!showCreateForm ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!configured}
                onClick={() => setShowCreateForm(true)}
              >
                Create stage
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {showCreateForm ? (
            <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] p-4">
              <PlacementSectionHeading
                title="Create stage"
                description="New stages start as Draft. Add them in the order students will move through."
              />
              <form action={createAction} className="mt-4 grid gap-3">
                <input type="hidden" name="driveId" value={driveId} />
                <label className="grid gap-1 text-sm">
                  Display name
                  <Input name="displayName" required minLength={2} maxLength={160} />
                  <FieldError result={createResult} name="displayName" />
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
                    defaultValue={String(
                      (sortedStages[sortedStages.length - 1]?.sequence_no ?? 0) + 1,
                    )}
                  />
                  <FieldError result={createResult} name="sequenceNo" />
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
                {createResult ? (
                  <PlacementFeedback ok={createResult.ok} message={createResult.message} />
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={!configured || createPending}>
                    {createPending ? "Creating…" : "Create stage"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowCreateForm(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </div>
          ) : null}

          {configured && sortedStages.length === 0 && !loadError ? (
            <PlacementEmptyState
              title="No selection stages yet"
              description="Create the first stage to start the shortlisting and selection pipeline for this drive."
              actionHint="Use Create stage to add a Draft stage."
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
                      <Link
                        href={`${basePath}/${driveId}/selection-stages?stageId=${row.id}`}
                        className="text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
                      >
                        Manage Stage
                      </Link>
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

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <PlacementSectionHeading
                  title="Candidate pool"
                  description="Generate candidates from a source, then record decisions for this stage."
                />
              </CardHeader>
              <CardContent className="space-y-4">
                <form action={generateAction} className="grid gap-3">
                  <input type="hidden" name="driveId" value={driveId} />
                  <input type="hidden" name="stageId" value={selected.id} />
                  <label className="grid gap-1 text-sm">
                    Source
                    <select
                      name="source"
                      className="rounded-md border border-input bg-background px-3 py-2"
                      value={generateSource}
                      disabled={!canGenerate}
                      onChange={(event) =>
                        setGenerateSource(
                          event.target.value as Exclude<
                            PlacementSelectionCandidateSource,
                            "COMPANY_SHORTLIST"
                          >,
                        )
                      }
                    >
                      {PLACEMENT_SELECTION_CANDIDATE_SOURCES.filter(
                        (source) => source !== "COMPANY_SHORTLIST",
                      ).map((source) => (
                        <option key={source} value={source}>
                          {PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS[source]}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-[var(--issm-muted)]">
                      {CANDIDATE_SOURCE_HELP[generateSource]}
                    </span>
                  </label>
                  <label className="grid gap-1 text-sm">
                    Assessment id (Phase 6 qualified only)
                    <Input
                      name="sourceRefId"
                      placeholder="Assessment UUID"
                      disabled={!canGenerate}
                    />
                    <span className="text-xs text-[var(--issm-muted)]">
                      Required when source is Phase 6 qualified. Leave blank for other sources.
                    </span>
                  </label>
                  <Button type="submit" disabled={!canGenerate || generatePending}>
                    {generatePending ? "Generating…" : "Generate candidates"}
                  </Button>
                </form>

                {generateResult ? (
                  <PlacementFeedback ok={generateResult.ok} message={generateResult.message} />
                ) : null}

                {candidates.length === 0 ? (
                  <PlacementEmptyState
                    title="No candidates yet"
                    description={
                      canGenerate
                        ? "Generate a pool from registered, present, Phase 6 qualified, or previous-stage progressed students."
                        : "Open this stage (or move to Results draft) before generating candidates."
                    }
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] border-collapse text-sm">
                      <thead>
                        <tr className="border-b text-left text-[var(--issm-muted)]">
                          <th className="px-2 py-2 font-medium">Name</th>
                          <th className="px-2 py-2 font-medium">Register no.</th>
                          <th className="px-2 py-2 font-medium">Source</th>
                          <th className="px-2 py-2 font-medium">GD group</th>
                          <th className="px-2 py-2 font-medium">Decision</th>
                        </tr>
                      </thead>
                      <tbody>
                        {candidates.map((row) => {
                          const decision = decisionsByStudent.get(row.student_id);
                          const isActive = selectedStudentId === row.student_id;
                          return (
                            <tr
                              key={row.id}
                              className={cn(
                                "border-b border-[var(--issm-line)]",
                                isActive ? "bg-[var(--issm-brand)]/5" : undefined,
                              )}
                            >
                              <td className="px-2 py-2">
                                <button
                                  type="button"
                                  className="font-medium text-[var(--issm-brand-dark)] hover:underline"
                                  onClick={() => setSelectedStudentId(row.student_id)}
                                >
                                  {row.student_profiles?.full_name ?? "—"}
                                </button>
                              </td>
                              <td className="px-2 py-2">
                                {row.student_profiles?.register_number ?? "—"}
                              </td>
                              <td className="px-2 py-2">
                                {PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS[row.source]}
                              </td>
                              <td className="px-2 py-2">{formatGdGroup(row.gd_group_code)}</td>
                              <td className="px-2 py-2">
                                {decision
                                  ? selectionDecisionLabelForStage(
                                      selected.stage_type,
                                      decision.decision,
                                    )
                                  : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <p className="text-xs text-[var(--issm-muted)]">
                  Students marked Progressed (or Qualified for GD) can feed the next stage when
                  you generate candidates with source &quot;Previous stage progressed&quot;.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <PlacementSectionHeading
                  title="Decision entry"
                  description="Update one candidate at a time. Labels adapt to the stage type; stored values stay the same."
                />
              </CardHeader>
              <CardContent className="space-y-3">
                {!canDecide ? (
                  <PlacementEmptyState
                    title="Decisions locked"
                    description="Decisions can be entered only while the stage is Open or Results draft."
                  />
                ) : (
                  <form action={decisionAction} className="grid gap-3">
                    <input type="hidden" name="driveId" value={driveId} />
                    <input type="hidden" name="stageId" value={selected.id} />
                    {candidates.length > 0 ? (
                      <label className="grid gap-1 text-sm">
                        Candidate
                        <select
                          name="studentId"
                          className="rounded-md border border-input bg-background px-3 py-2"
                          required
                          value={selectedCandidate?.student_id ?? ""}
                          onChange={(event) =>
                            setSelectedStudentId(event.target.value || null)
                          }
                        >
                          <option value="" disabled>
                            Select a candidate
                          </option>
                          {candidates.map((row) => (
                            <option key={row.id} value={row.student_id}>
                              {row.student_profiles?.full_name ?? "Unknown"} ·{" "}
                              {row.student_profiles?.register_number ?? row.student_id}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <>
                        <PlacementEmptyState
                          title="No candidates in pool yet"
                          description="Generate candidates first, or enter a student id below when creating from company shortlist."
                        />
                        <label className="grid gap-1 text-sm">
                          Student id
                          <Input
                            name="studentId"
                            required
                            value={selectedStudentId ?? ""}
                            onChange={(event) =>
                              setSelectedStudentId(event.target.value || null)
                            }
                            placeholder="Student UUID"
                          />
                        </label>
                      </>
                    )}
                    <label className="grid gap-1 text-sm">
                      Decision
                      <select
                        name="decision"
                        className="rounded-md border border-input bg-background px-3 py-2"
                        defaultValue={existingDecision?.decision ?? "PENDING"}
                        key={`${selectedCandidate?.student_id ?? selectedStudentId ?? "none"}-${existingDecision?.decision ?? "PENDING"}`}
                      >
                        {PLACEMENT_SELECTION_DECISIONS.map((decision) => (
                          <option key={decision} value={decision}>
                            {selectionDecisionLabelForStage(selected.stage_type, decision)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {selected.stage_type === "GROUP_DISCUSSION" ? (
                      <label className="grid gap-1 text-sm">
                        GD group / batch
                        <Input
                          name="gdGroupCode"
                          maxLength={40}
                          key={selectedCandidate?.student_id ?? "none"}
                          defaultValue={selectedCandidate?.gd_group_code ?? ""}
                          placeholder="e.g. A"
                        />
                      </label>
                    ) : (
                      <input type="hidden" name="gdGroupCode" value="" />
                    )}
                    <label className="grid gap-1 text-sm">
                      Remarks (staff)
                      <Input name="remarks" maxLength={1000} />
                    </label>
                    <label className="grid gap-1 text-sm">
                      Correction reason
                      <Input name="reason" maxLength={500} />
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="ensureCompanyShortlist" value="true" />
                      Allow create from company shortlist
                    </label>
                    <Button
                      type="submit"
                      disabled={
                        decisionPending ||
                        (candidates.length > 0 ? !selectedCandidate : !selectedStudentId)
                      }
                    >
                      {decisionPending ? "Saving…" : "Save decision"}
                    </Button>
                    {decisionResult ? (
                      <PlacementFeedback
                        ok={decisionResult.ok}
                        message={decisionResult.message}
                      />
                    ) : null}
                    {existingDecision ? (
                      <p className="text-xs text-[var(--issm-muted)]">
                        Current:{" "}
                        {selectionDecisionLabelForStage(
                          selected.stage_type,
                          existingDecision.decision,
                        )}{" "}
                        ({PLACEMENT_SELECTION_DECISION_LABELS[existingDecision.decision]})
                        {existingDecision.correction_reason
                          ? ` · corrected: ${existingDecision.correction_reason}`
                          : ""}
                      </p>
                    ) : null}
                  </form>
                )}
              </CardContent>
            </Card>
          </div>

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
          description="Create a stage, then open Manage Stage to work on candidates and decisions."
        />
      ) : null}
    </div>
  );
}
