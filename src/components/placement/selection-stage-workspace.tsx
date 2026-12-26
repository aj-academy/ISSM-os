"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus } from "lucide-react";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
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
  PLACEMENT_ROW_ACTION,
  PLACEMENT_TD,
} from "@/components/placement/placement-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import type { DriveRoundCount } from "@/lib/placement/drive-student-journey";

function compareTextThenId(leftText: string, rightText: string, leftId: string, rightId: string) {
  const primary = leftText.localeCompare(rightText, "en", { sensitivity: "base", numeric: true });
  if (primary !== 0) return primary;
  if (leftId === rightId) return 0;
  return leftId < rightId ? -1 : 1;
}
import {
  defaultRoundCandidateSource,
  eligibleHiringStudentIds,
  emptyBulkSave,
  formatBulkSave,
  recordBulkSave,
  type HiringPresentStudent,
  type RecruitmentFunnelRow,
  recruitmentFunnelCounts,
  staffFinalResult,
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
  PLACEMENT_SELECTION_STAGE_STATUS_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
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
  roundCounts: _roundCounts = {},
  assessments: _assessments = [],
  publishedAssessments = [],
  studentOptions = [],
  journeyRows = [],
  presentStudents = [],
  decisionsByStage = {},
  enteredStudentIds = [],
  previousByStudent: _previousByStudent = {},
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
  presentStudents?: HiringPresentStudent[];
  decisionsByStage?: Record<string, Array<{ studentId: string; decision: string }>>;
  enteredStudentIds?: string[];
  previousByStudent?: Record<string, { name: string; decision: string | null }>;
  timeZone: string | null;
  basePath?: string;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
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
  const funnel = recruitmentFunnelCounts({
    rows: journeyRows,
    enteredStudentIds,
  });
  const company = companyName(drive);
  const stageIndex = selected ? activeStages.findIndex((stage) => stage.id === selected.id) : -1;
  const previousStage = stageIndex > 0 ? activeStages[stageIndex - 1] : null;
  const eligibleIds = selected
    ? eligibleHiringStudentIds({
        stageIndex: stageIndex < 0 ? 0 : stageIndex,
        presentStudentIds: presentStudents.map((row) => row.studentId),
        previousDecisions: previousStage ? (decisionsByStage[previousStage.id] ?? []) : [],
      })
    : presentStudents.map((row) => row.studentId);
  const presentById = useMemo(
    () => new Map(presentStudents.map((row) => [row.studentId, row])),
    [presentStudents],
  );
  const candidateById = useMemo(
    () => new Map(candidates.map((row) => [row.student_id, row])),
    [candidates],
  );
  const rosterLines = eligibleIds.map((studentId) => {
    const student = presentById.get(studentId);
    const candidate = candidateById.get(studentId);
    const decision = decisionsByStudent.get(studentId);
    return {
      studentId,
      name: candidate?.student_profiles?.full_name || student?.name || "Name unavailable",
      registerNumber: candidate?.student_profiles?.register_number || student?.registerNumber || "—",
      campus: candidate?.student_profiles?.campus || student?.campus || "—",
      specialization: candidate?.student_profiles?.specialization || student?.specialization || "—",
      decision: decision?.decision ?? null,
      finalSelection: student?.finalSelection ?? "NONE",
    };
  });
  type RosterLine = (typeof rosterLines)[number];
  const orderedPresentStudents = useMemo(
    () =>
      presentStudents
        .slice()
        .sort((left, right) =>
          compareTextThenId(
            `${left.registerNumber} ${left.name}`,
            `${right.registerNumber} ${right.name}`,
            left.studentId,
            right.studentId,
          ),
        ),
    [presentStudents],
  );
  const orderedRosterLines = rosterLines
    .slice()
    .sort((left, right) =>
      compareTextThenId(
        `${left.registerNumber} ${left.name}`,
        `${right.registerNumber} ${right.name}`,
        left.studentId,
        right.studentId,
      ),
    );
  const presentColumns = useMemo<IssmDataTableColumn<HiringPresentStudent>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => `${row.name} ${row.registerNumber}`,
      },
      { key: "campus", label: "Campus", getValue: (row) => row.campus ?? "" },
      {
        key: "specialization",
        label: "Specialization",
        getValue: (row) => row.specialization ?? "",
      },
      { key: "attendance", label: "Attendance", sortable: false, getValue: () => "Present" },
      { key: "progress", label: "Hiring Progress", sortable: false, getValue: () => "" },
      { key: "current", label: "Current Result", sortable: false, getValue: () => "Pending" },
      {
        key: "final",
        label: "Final Result",
        getValue: (row) => staffFinalResult(row.finalSelection),
      },
    ],
    [],
  );
  const rosterColumns: IssmDataTableColumn<RosterLine>[] = [
    { key: "select", label: "Select", sortable: false, getValue: () => "" },
    {
      key: "student",
      label: "Student",
      getValue: (row) => `${row.name} ${row.registerNumber}`,
    },
    { key: "campus", label: "Campus", getValue: (row) => row.campus },
    { key: "specialization", label: "Specialization", getValue: (row) => row.specialization },
    { key: "attendance", label: "Attendance", sortable: false, getValue: () => "Present" },
    {
      key: "progress",
      label: "Hiring Progress",
      getValue: () => selected?.display_name ?? "",
    },
    {
      key: "current",
      label: "Current Result",
      getValue: (row) =>
        selected ? roundResultLabel(selected.stage_type, row.decision) : "",
    },
    {
      key: "final",
      label: "Final Result",
      getValue: (row) => staffFinalResult(row.finalSelection),
    },
  ];
  const enteredCount = candidates.filter((row) => eligibleIds.includes(row.student_id)).length;
  const canMarkStage =
    selected != null &&
    (selected.status === "DRAFT" || selected.status === "OPEN" || selected.status === "RESULTS_DRAFT");

  async function prepareStageForMarks() {
    if (!selected) return false;
    if (selected.status === "DRAFT") {
      const openBody = new FormData();
      openBody.set("driveId", driveId);
      openBody.set("id", selected.id);
      openBody.set("expectedStatus", "DRAFT");
      openBody.set("nextStatus", "OPEN");
      const opened = await transitionPlacementSelectionStageAction(openBody);
      if (!opened.ok) {
        setPoolNotice(opened.message);
        return false;
      }
    } else if (!canEnterSelectionDecisions(selected.status)) {
      setPoolNotice("Results can be recorded while this stage is open.");
      return false;
    }
    const missing = eligibleIds.some((id) => !candidateById.has(id));
    if (missing || candidates.length === 0) {
      const generateBody = new FormData();
      generateBody.set("driveId", driveId);
      generateBody.set("stageId", selected.id);
      generateBody.set("source", defaultSource);
      generateBody.set("sourceRefId", "");
      const generated = await generatePlacementSelectionCandidatesAction(generateBody);
      if (!generated.ok) {
        setPoolNotice(generated.message);
        return false;
      }
    }
    return true;
  }

  async function markDecisions(studentIds: string[], decision: "PROGRESSED" | "NOT_PROGRESSED") {
    if (!selected || studentIds.length === 0 || bulkPending) return;
    const accepted = await ask("UPDATE", {
      title: decision === "PROGRESSED" ? "Progress these students?" : "Mark these students as not progressed?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    setBulkPending(true);
    setPoolNotice(null);
    const ready = await prepareStageForMarks();
    if (!ready) {
      setBulkPending(false);
      report({ ok: false, message: "Unable to prepare this stage. Please try again." });
      return;
    }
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
    report(
      { ok: tally.failed === 0, message: formatBulkSave(tally) },
      { partial: tally.saved > 0 && tally.failed > 0, error: "Unable to save these decisions. Please try again." },
    );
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
          {funnel.present} · Final Cleared {funnel.finalSelected} · Offers {funnel.offers} ·
          Accepted {funnel.accepted} · Joined {funnel.joined}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {activeStages.map((stage) => {
          const active = selected?.id === stage.id;
          return (
            <Link
              key={stage.id}
              href={`${basePath}/${driveId}/selection-stages?stageId=${stage.id}`}
              className={
                active
                  ? "inline-flex min-h-10 items-center rounded-md bg-[var(--issm-navy)] px-3 text-sm font-medium text-white"
                  : "inline-flex min-h-10 items-center rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm font-medium text-[var(--issm-navy)]"
              }
            >
              {stage.display_name}
            </Link>
          );
        })}
        <Link
          href={`${basePath}/${driveId}/final-selection`}
          className="inline-flex min-h-10 items-center rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm font-medium text-[var(--issm-navy)]"
        >
          Final Result
        </Link>
        <Button
          type="button"
          variant="outline"
          disabled={!configured}
          onClick={() => {
            setCreateNotice(null);
            setShowCreateForm(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add Stage
        </Button>
      </div>
      {createNotice ? <PlacementFeedback ok message={createNotice} /> : null}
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
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}

      {!selected ? (
        <div className="space-y-3">
          <p className="text-xs text-[var(--issm-muted)]">
            Available {presentStudents.length} · Entered 0
          </p>
          {presentStudents.length === 0 ? (
            <p className="text-sm text-[var(--issm-muted)]">No present students.</p>
          ) : (
            <div className="issm-placements-directory">
              <IssmDataTable
                tableId="placement-selection-present"
                rows={orderedPresentStudents}
                columns={presentColumns}
                getRowKey={(row) => row.studentId}
                emptyMessage="No present students."
                searchPlaceholder="Search students…"
                tableClassName="min-w-[720px]"
                renderRow={(row) => (
                  <>
                    <td className={PLACEMENT_TD}>
                      <div className="font-medium text-[var(--issm-navy)]">
                        {row.name || "Name unavailable"}
                      </div>
                      <div className="text-xs text-[var(--issm-muted)]">
                        {row.registerNumber || "—"}
                      </div>
                    </td>
                    <td className={PLACEMENT_TD}>{row.campus || "—"}</td>
                    <td className={PLACEMENT_TD}>{row.specialization || "—"}</td>
                    <td className={PLACEMENT_TD}>Present</td>
                    <td className={PLACEMENT_TD}>—</td>
                    <td className={PLACEMENT_TD}>Pending</td>
                    <td className={PLACEMENT_TD}>{staffFinalResult(row.finalSelection)}</td>
                  </>
                )}
              />
            </div>
          )}
        </div>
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
              <form data-issm-confirm="save" action={transitionAction} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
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
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canGenerate || bulkPending}
                  onClick={() => {
                    if (!selected || bulkPending) return;
                    void (async () => {
                    const accepted = await ask("SAVE", {
                      title: "Start this round?",
                      message: "Are you sure you want to save these changes?",
                      confirmLabel: "Save",
                    });
                    if (!accepted) return;
                    const body = new FormData();
                    body.set("driveId", driveId);
                    body.set("stageId", selected.id);
                    body.set("source", defaultSource);
                    body.set("sourceRefId", "");
                    setPoolNotice(null);
                    setBulkPending(true);
                    void generatePlacementSelectionCandidatesAction(body).then((result) => {
                      setBulkPending(false);
                      setPoolNotice(result.message);
                      report(result);
                      if (result.ok) router.refresh();
                    });
                    })();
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
              </details>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[var(--issm-navy)]">Students</h3>
                  <p className="text-xs text-[var(--issm-muted)]">
                    Available {rosterLines.length} · Entered {enteredCount}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!canMarkStage || bulkPending || rosterLines.length === 0}
                    onClick={() =>
                      markDecisions(
                        rosterLines.map((row) => row.studentId),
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
                    className={PLACEMENT_ROW_ACTION}
                    disabled={!canMarkStage || bulkPending || checkedIds.length === 0}
                    onClick={() => markDecisions(checkedIds, "PROGRESSED")}
                  >
                    Mark Cleared
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className={PLACEMENT_ROW_ACTION}
                    disabled={!canMarkStage || bulkPending || checkedIds.length === 0}
                    onClick={() => markDecisions(checkedIds, "NOT_PROGRESSED")}
                  >
                    Mark Not Cleared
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

              {rosterLines.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">
                  {presentStudents.length === 0
                    ? "No present students."
                    : "No cleared students from the previous stage."}
                </p>
              ) : (
                <div className="issm-placements-directory">
                  <IssmDataTable
                    tableId="placement-selection-roster"
                    rows={orderedRosterLines}
                    columns={rosterColumns}
                    getRowKey={(row) => row.studentId}
                    emptyMessage="No cleared students from the previous stage."
                    searchPlaceholder="Search students…"
                    tableClassName="min-w-[720px]"
                    renderRow={(row) => {
                      const finalLabel = staffFinalResult(row.finalSelection);
                      return (
                        <>
                          <td className={PLACEMENT_TD}>
                            <input
                              type="checkbox"
                              checked={checkedIds.includes(row.studentId)}
                              onChange={(event) =>
                                setCheckedIds((current) =>
                                  event.target.checked
                                    ? [...current, row.studentId]
                                    : current.filter((id) => id !== row.studentId),
                                )
                              }
                              aria-label={`Select ${row.name}`}
                            />
                          </td>
                          <td className={PLACEMENT_TD}>
                            <div className="font-medium text-[var(--issm-navy)]">{row.name}</div>
                            <div className="text-xs text-[var(--issm-muted)]">
                              {row.registerNumber}
                            </div>
                          </td>
                          <td className={PLACEMENT_TD}>{row.campus || "—"}</td>
                          <td className={PLACEMENT_TD}>{row.specialization || "—"}</td>
                          <td className={PLACEMENT_TD}>Present</td>
                          <td className={PLACEMENT_TD}>{selected.display_name}</td>
                          <td className={PLACEMENT_TD}>
                            {roundResultLabel(selected.stage_type, row.decision)}
                          </td>
                          <td className={PLACEMENT_TD}>{finalLabel}</td>
                        </>
                      );
                    }}
                  />
                </div>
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
                description="CSV columns: register number, decision, GD group, remarks. Header names may also be register_number, decision, gd_group_code, and remarks."
              />
            <div className="mt-3">
              {!canDecide ? (
                <PlacementEmptyState
                  title="Import unavailable"
                  description="Bulk import is available while the stage is Open or Results draft."
                />
              ) : (
                <form data-issm-confirm="save" action={importAction} className="grid gap-3">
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
                  <Button type="submit" disabled={importPending} loading={importPending} loadingLabel="Importing…">
                    Import CSV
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
      ) : null}

      {showCreateForm ? (
        <CreateStageModal
          driveId={driveId}
          configured={configured}
          nextSequence={(sortedStages[sortedStages.length - 1]?.sequence_no ?? 0) + 1}
          onClose={() => setShowCreateForm(false)}
          onSuccess={(message, stageId) => {
            setCreateNotice(message);
            setShowCreateForm(false);
            if (stageId) {
              router.push(`${basePath}/${driveId}/selection-stages?stageId=${stageId}`);
            } else {
              router.refresh();
            }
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
  onSuccess: (message: string, stageId?: string) => void;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementSelectionStageAction(formData),
    null,
  );

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message, result.id);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title="Add Stage"
      size="md"
      onClose={onClose}
    >
      <form data-issm-confirm="save" action={formAction} className="grid gap-3">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="sequenceNo" value={String(nextSequence)} />
        <input type="hidden" name="stageMode" value="" />
        <input type="hidden" name="scheduledAt" value="" />
        <input type="hidden" name="venue" value="" />
        <input type="hidden" name="instructions" value="" />
        <label className="grid gap-1 text-sm">
          Stage name
          <Input name="displayName" required minLength={2} maxLength={160} />
          <FieldError result={result} name="displayName" />
        </label>
        <input type="hidden" name="stageType" value="OTHER" />
        {result && !result.ok ? (
          <PlacementFeedback ok={false} message={result.message} />
        ) : null}
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={!configured || pending} loading={pending} loadingLabel="Saving...">
            Add Stage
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
      <form data-issm-confirm="save" action={formAction} className="grid gap-3">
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
          <Button type="submit" disabled={pending} loading={pending} loadingLabel="Adding…">
            Add students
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
      <form data-issm-confirm="save" action={formAction} className="grid gap-3">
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
          <Button type="submit" disabled={pending} loading={pending} loadingLabel="Saving…">
            Save decision
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}
