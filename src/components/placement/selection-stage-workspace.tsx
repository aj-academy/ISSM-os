"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus } from "lucide-react";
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
import { HiringJourneyBoard, OpenedRoundBar } from "@/components/placement/hiring-journey-board";
import type { DriveRoundCount } from "@/lib/placement/drive-student-journey";
import {
  defaultRoundCandidateSource,
  emptyBulkSave,
  formatBulkSave,
  recordBulkSave,
  type RecruitmentFunnelRow,
  recruitmentFunnelCounts,
  roundAvailability,
  staffRoundResult,
} from "@/lib/placement/hiring-flow";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import {
  ALLOWED_SELECTION_STAGE_TRANSITIONS,
  canEnterSelectionDecisions,
  canGenerateSelectionCandidates,
} from "@/lib/placement/selection-lifecycle";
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
  PLACEMENT_DRIVE_STATUS_LABELS,
  PLACEMENT_SELECTION_DECISION_LABELS,
  PLACEMENT_SELECTION_DECISIONS,
  PLACEMENT_WORK_MODE_LABELS,
  PLACEMENT_SELECTION_STAGE_MODE_LABELS,
  PLACEMENT_SELECTION_STAGE_MODES,
  PLACEMENT_SELECTION_STAGE_STATUS_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPES,
  selectionDecisionLabelForStage,
  type PlacementAssessmentListItem,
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
  PREVIOUS_STAGE: "Students cleared on the previous round.",
};

function companyName(drive: DriveRow) {
  const nested = drive.placement_companies as
    | { company_name?: string }
    | { company_name?: string }[]
    | null
    | undefined;
  const row = Array.isArray(nested) ? nested[0] : nested;
  return typeof row?.company_name === "string" ? row.company_name : "";
}

function roundResultLabel(
  stageType: PlacementSelectionStageListItem["stage_type"],
  decision: PlacementSelectionDecision["decision"] | null | undefined,
) {
  if (decision == null || decision === "PENDING" || decision === "PROGRESSED" || decision === "NOT_PROGRESSED") {
    return staffRoundResult(decision) ?? "Pending";
  }
  return selectionDecisionLabelForStage(stageType, decision);
}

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

export function SelectionStageWorkspace({
  drive,
  stages,
  selectedStageId,
  candidates,
  decisions,
  configured,
  loadError,
  canPublish,
  roundCounts = {},
  assessments = [],
  publishedAssessments = [],
  studentOptions = [],
  journeyRows = [],
  enteredStudentIds = [],
  previousByStudent = {},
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
  roundCounts?: Record<string, DriveRoundCount>;
  assessments?: PlacementAssessmentListItem[];
  publishedAssessments?: { id: string; name: string }[];
  studentOptions?: { id: string; name: string; registerNumber: string }[];
  journeyRows?: RecruitmentFunnelRow[];
  enteredStudentIds?: string[];
  previousByStudent?: Record<string, { name: string; decision: string | null }>;
  timeZone: string | null;
  basePath?: string;
}) {
  const router = useRouter();
  const driveId = String(drive.id);
  const sortedStages = useMemo(
    () => [...stages].sort((a, b) => a.sequence_no - b.sequence_no),
    [stages],
  );
  const selected = selectedStageId
    ? sortedStages.find((row) => row.id === selectedStageId) ?? null
    : null;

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
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [bulkReason, setBulkReason] = useState("");
  const [bulkPending, setBulkPending] = useState(false);
  const activeStages = sortedStages.filter((stage) => stage.status !== "CANCELLED");
  const roundIndex = selected ? activeStages.findIndex((stage) => stage.id === selected.id) : 0;
  const defaultSource = defaultRoundCandidateSource(roundIndex < 0 ? 0 : roundIndex);
  const presentCount = journeyRows.filter((row) => row.attendance === "PRESENT").length;
  const availability = useMemo(
    () =>
      roundAvailability({
        presentCount,
        stages: sortedStages.map((stage) => ({
          id: stage.id,
          sequence: stage.sequence_no,
          status: stage.status,
          entered: roundCounts[stage.id]?.students ?? 0,
          cleared: roundCounts[stage.id]?.progressed ?? 0,
        })),
      }),
    [presentCount, roundCounts, sortedStages],
  );
  const funnel = recruitmentFunnelCounts({
    rows: journeyRows,
    enteredStudentIds,
  });
  const selectedAvailability = selected
    ? (availability[selected.id] ?? { available: presentCount, entered: candidates.length })
    : null;
  const company = companyName(drive);

  async function markDecisions(studentIds: string[], decision: "PROGRESSED" | "NOT_PROGRESSED") {
    if (!selected || studentIds.length === 0 || bulkPending) return;
    setBulkPending(true);
    setPoolNotice(null);
    let tally = emptyBulkSave();
    for (const studentId of studentIds) {
      const current = decisionsByStudent.get(studentId);
      if (current?.decision === decision) continue;
      const body = new FormData();
      body.set("driveId", driveId);
      body.set("stageId", selected.id);
      body.set("studentId", studentId);
      body.set("decision", decision);
      if (current && current.decision !== "PENDING") body.set("reason", bulkReason);
      const result = await upsertPlacementSelectionDecisionAction(body);
      tally = recordBulkSave(tally, result.ok);
    }
    setBulkPending(false);
    setPoolNotice(formatBulkSave(tally));
    if (tally.saved > 0) router.refresh();
  }

  const audience =
    drive.application_audience === "OPEN"
      ? "Open"
      : drive.application_audience === "RESTRICTED"
        ? "Restricted"
        : "";
  const workMode =
    PLACEMENT_WORK_MODE_LABELS[String(drive.work_mode) as keyof typeof PLACEMENT_WORK_MODE_LABELS] ??
    "";
  const driveStatus =
    PLACEMENT_DRIVE_STATUS_LABELS[String(drive.status) as keyof typeof PLACEMENT_DRIVE_STATUS_LABELS] ??
    String(drive.status ?? "");

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-[var(--issm-navy)]">
          {[company, String(drive.job_role || drive.title || "Drive")].filter(Boolean).join(" · ")}
        </h2>
        <p className="text-sm text-[var(--issm-muted)]">{driveStatus}</p>
        <p className="text-xs text-[var(--issm-muted)]">
          {[
            typeof drive.drive_start_at === "string" ? drive.drive_start_at.slice(0, 10) : "",
            drive.job_location ? String(drive.job_location) : "",
            workMode,
            audience,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="text-xs text-[var(--issm-muted)]">
          Candidates {funnel.candidates} · Participating {funnel.participating} · Present{" "}
          {funnel.present} · Hiring Journey {funnel.hiringJourney} · Final Selected{" "}
          {funnel.finalSelected} · Offers {funnel.offers} · Accepted {funnel.accepted} · Joined{" "}
          {funnel.joined}
        </p>
      </div>
      {selected ? (
        <OpenedRoundBar
          driveId={driveId}
          stageId={selected.id}
          stageName={selected.display_name}
          stageType={selected.stage_type}
          available={selectedAvailability?.available ?? 0}
          entered={selectedAvailability?.entered ?? candidates.length}
          basePath={basePath}
        />
      ) : (
        <>
          <div className="flex justify-end">
            <Button
              type="button"
              disabled={!configured}
              onClick={() => {
                setCreateNotice(null);
                setShowCreateForm(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add Round
            </Button>
          </div>
          {createNotice ? <PlacementFeedback ok message={createNotice} /> : null}
          <HiringJourneyBoard
            driveId={driveId}
            assessments={assessments}
            stages={stages}
            roundCounts={roundCounts}
            availability={availability}
            basePath={basePath}
          />
        </>
      )}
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

      {selected ? (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <CardDescription>
                    {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[selected.stage_type]}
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
              <details className="group rounded-md border border-[var(--issm-line)] px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-[var(--issm-navy)] [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                  Advanced
                </summary>
              {!canPublish ? (
                <p className="mt-3 text-xs text-[var(--issm-muted)]">
                  Final publication to students requires Placement Head.
                </p>
              ) : null}
              <form action={transitionAction} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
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

              {transitionResult ? (
                <PlacementFeedback
                  ok={transitionResult.ok}
                  message={transitionResult.message}
                />
              ) : null}
              </details>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[var(--issm-navy)]">Students</h3>
                  <p className="text-xs text-[var(--issm-muted)]">
                    Available {selectedAvailability?.available ?? 0} · Entered{" "}
                    {selectedAvailability?.entered ?? candidates.length}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canDecide || bulkPending || candidates.length === 0}
                    onClick={() =>
                      markDecisions(
                        candidates.map((row) => row.student_id),
                        "PROGRESSED",
                      )
                    }
                  >
                    Mark All Cleared
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canDecide || bulkPending || checkedIds.length === 0}
                    onClick={() => markDecisions(checkedIds, "PROGRESSED")}
                  >
                    Mark Cleared
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canDecide || bulkPending || checkedIds.length === 0}
                    onClick={() => markDecisions(checkedIds, "NOT_PROGRESSED")}
                  >
                    Mark Not Cleared
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canGenerate || bulkPending}
                    onClick={() => {
                      const body = new FormData();
                      body.set("driveId", driveId);
                      body.set("stageId", selected.id);
                      body.set("source", defaultSource);
                      body.set("sourceRefId", "");
                      setPoolNotice(null);
                      setBulkPending(true);
                      void generatePlacementSelectionCandidatesAction(body).then((result) => {
                        setBulkPending(false);
                        setPoolNotice(result.ok ? result.message : result.message);
                        if (result.ok) router.refresh();
                      });
                    }}
                  >
                    Start Round
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canDecide}
                    onClick={() => {
                      setPoolNotice(null);
                      const pending = candidates.find(
                        (row) => !decisionsByStudent.has(row.student_id),
                      );
                      setDecisionModal(
                        pending
                          ? { kind: "candidate", studentId: pending.student_id }
                          : { kind: "manual" },
                      );
                    }}
                  >
                    Record Results
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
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
              {poolNotice ? <PlacementFeedback ok={!poolNotice.includes("failed") || poolNotice.includes(", 0 failed")} message={poolNotice} /> : null}
              <label className="block text-xs text-[var(--issm-muted)]" htmlFor="round-correction-reason">
                Correction reason
              </label>
              <Input
                id="round-correction-reason"
                value={bulkReason}
                onChange={(event) => setBulkReason(event.target.value)}
                placeholder="Required when changing a saved result"
              />

              {candidates.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">No students found.</p>
              ) : (
                <PlacementTable minWidth={640}>
                  <thead>
                    <tr className={PLACEMENT_TR_HEAD}>
                      <th className={PLACEMENT_TH}>
                        <span className="sr-only">Select</span>
                      </th>
                      <th className={PLACEMENT_TH}>Student</th>
                      <th className={PLACEMENT_TH}>Campus</th>
                      <th className={PLACEMENT_TH}>Specialization</th>
                      <th className={PLACEMENT_TH}>Previous Stage</th>
                      <th className={PLACEMENT_TH}>Result</th>
                      <th className={PLACEMENT_TH_LAST}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((row) => {
                      const decision = decisionsByStudent.get(row.student_id);
                      const previous = previousByStudent[row.student_id];
                      const previousResult = staffRoundResult(previous?.decision) ?? "—";
                      return (
                        <tr key={row.id} className={PLACEMENT_TR_BODY}>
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
                              aria-label={`Select ${row.student_profiles?.full_name || "student"}`}
                            />
                          </td>
                          <td className={PLACEMENT_TD}>
                            <div className="font-medium text-[var(--issm-navy)]">
                              {row.student_profiles?.full_name || "Name unavailable"}
                            </div>
                            <div className="text-xs text-[var(--issm-muted)]">
                              {row.student_profiles?.register_number || "—"}
                            </div>
                          </td>
                          <td className={PLACEMENT_TD}>{row.student_profiles?.campus || "—"}</td>
                          <td className={PLACEMENT_TD}>
                            {row.student_profiles?.specialization || "—"}
                          </td>
                          <td className={PLACEMENT_TD}>
                            <div>{previous?.name ?? "—"}</div>
                            <div className="text-xs text-[var(--issm-muted)]">{previousResult}</div>
                          </td>
                          <td className={PLACEMENT_TD}>
                            {roundResultLabel(selected.stage_type, decision?.decision)}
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

            </CardContent>
          </Card>

          <details className="group rounded-md border border-[var(--issm-line)] px-3 py-2">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-[var(--issm-navy)] [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
              Import
            </summary>
            <div className="mt-3">
              <PlacementSectionHeading
                title="Bulk import"
                description="CSV columns: register_number, decision, gd_group_code, remarks"
              />
            <div className="mt-3">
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
            </div>
            </div>
          </details>
        </>
      ) : configured && !loadError && sortedStages.length > 0 ? (
        <PlacementEmptyState title="No round open" description="Open a round to record results." />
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
          defaultSource={defaultSource}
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
      title="Add Round"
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
            defaultValue="OTHER"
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
            {pending ? "Saving..." : "Add Round"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}

function GenerateCandidatesModal({
  driveId,
  stageId,
  defaultSource,
  publishedAssessments,
  onClose,
  onSuccess,
}: {
  driveId: string;
  stageId: string;
  defaultSource: Exclude<PlacementSelectionCandidateSource, "COMPANY_SHORTLIST">;
  publishedAssessments: { id: string; name: string }[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [source, setSource] = useState<
    Exclude<PlacementSelectionCandidateSource, "COMPANY_SHORTLIST">
  >(defaultSource);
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
          ? "Record a decision for a student who is not already in this round."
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
