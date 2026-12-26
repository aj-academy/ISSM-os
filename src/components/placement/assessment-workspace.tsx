"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import {
  PlacementAssessmentOutcomeBadge,
  PlacementAssessmentStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSectionHeading,
} from "@/components/placement/placement-ui";
import {
  PLACEMENT_ROW_ACTION,
  PLACEMENT_TD,
} from "@/components/placement/placement-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDriveDateTime, toDateTimeLocalValue } from "@/lib/placement/drive-lifecycle";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import {
  bulkImportPlacementAssessmentResultsAction,
  createPlacementAssessmentAction,
  generatePlacementAssessmentParticipantsAction,
  transitionPlacementAssessmentAction,
  upsertPlacementAssessmentResultAction,
  type PlacementActionResult,
  type PlacementAssessmentImportActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_ASSESSMENT_MODE_LABELS,
  PLACEMENT_ASSESSMENT_MODES,
  PLACEMENT_ASSESSMENT_OUTCOME_LABELS,
  PLACEMENT_ASSESSMENT_OUTCOMES,
  PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCE_LABELS,
  PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCES,
  PLACEMENT_ASSESSMENT_SCORING_MODE_LABELS,
  PLACEMENT_ASSESSMENT_SCORING_MODES,
  PLACEMENT_ASSESSMENT_TYPE_LABELS,
  PLACEMENT_ASSESSMENT_TYPES,
  type PlacementAssessmentListItem,
  type PlacementAssessmentOutcome,
  type PlacementAssessmentParticipant,
  type PlacementAssessmentResult,
  type PlacementAssessmentStatus,
} from "@/types/placement";
import {
  ALLOWED_ASSESSMENT_TRANSITIONS,
  canEnterAssessmentResults,
  canGenerateAssessmentParticipants,
} from "@/lib/placement/assessment-lifecycle";

type DriveRow = Record<string, unknown>;

function compareTextThenId(leftText: string, rightText: string, leftId: string, rightId: string) {
  const primary = leftText.localeCompare(rightText, "en", { sensitivity: "base", numeric: true });
  if (primary !== 0) return primary;
  if (leftId === rightId) return 0;
  return leftId < rightId ? -1 : 1;
}

function FieldError({
  result,
  name,
}: {
  result: PlacementActionResult | null;
  name: string;
}) {
  if (!result || result.ok || !result.fieldErrors?.[name]) return null;
  return <p className="text-xs text-destructive">{result.fieldErrors[name]}</p>;
}

function formatMarks(value: number | string | null | undefined) {
  if (value == null || value === "") return null;
  return String(value);
}

export function AssessmentWorkspace({
  drive,
  assessments,
  selectedAssessmentId,
  participants,
  results,
  configured,
  loadError,
  canPublish,
  timeZone,
  basePath = PLACEMENTS_DRIVES,
}: {
  drive: DriveRow;
  assessments: PlacementAssessmentListItem[];
  selectedAssessmentId: string | null;
  participants: PlacementAssessmentParticipant[];
  results: PlacementAssessmentResult[];
  configured: boolean;
  loadError?: string;
  canPublish: boolean;
  timeZone: string | null;
  basePath?: string;
}) {
  const driveId = String(drive.id);
  const selected =
    assessments.find((row) => row.id === selectedAssessmentId) ?? assessments[0] ?? null;
  const [showCreate, setShowCreate] = useState(false);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const selectedParticipant =
    participants.find((row) => row.student_id === selectedStudentId) ?? null;
  const existingResult = selectedParticipant
    ? results.find((row) => row.student_id === selectedParticipant.student_id) ?? null
    : null;

  const resultsByStudent = useMemo(() => {
    const map = new Map<string, PlacementAssessmentResult>();
    for (const row of results) {
      map.set(row.student_id, row);
    }
    return map;
  }, [results]);

  const orderedAssessments = useMemo(
    () =>
      assessments
        .slice()
        .sort((left, right) => compareTextThenId(left.name, right.name, left.id, right.id)),
    [assessments],
  );
  const assessmentColumns = useMemo<IssmDataTableColumn<PlacementAssessmentListItem>[]>(
    () => [
      { key: "name", label: "Name", getValue: (row) => row.name },
      {
        key: "type",
        label: "Type",
        getValue: (row) => PLACEMENT_ASSESSMENT_TYPE_LABELS[row.assessment_type],
      },
      {
        key: "mode",
        label: "Mode",
        getValue: (row) => PLACEMENT_ASSESSMENT_MODE_LABELS[row.assessment_mode],
      },
      {
        key: "scoring",
        label: "Scoring",
        getValue: (row) => PLACEMENT_ASSESSMENT_SCORING_MODE_LABELS[row.scoring_mode],
      },
      {
        key: "marks",
        label: "Marks",
        getValue: (row) => {
          const maxMarks = formatMarks(row.max_marks);
          const qualifying = formatMarks(row.qualifying_marks);
          return [maxMarks != null ? `Max ${maxMarks}` : null, qualifying != null ? `Qualify ${qualifying}` : null]
            .filter(Boolean)
            .join(" · ");
        },
      },
      { key: "status", label: "Status", getValue: (row) => row.status },
      { key: "action", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load assessments</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <PlacementSectionHeading
            title="Assessments"
            description="Name, participants, and results for this drive."
          />
          <Button
            type="button"
            size="sm"
            disabled={!configured}
            onClick={() => {
              setCreateNotice(null);
              setShowCreate(true);
            }}
          >
            Create assessment
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {createNotice ? <PlacementFeedback ok message={createNotice} /> : null}
          {!configured ? (
            <p className="text-sm text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p>
          ) : null}

          {configured && assessments.length === 0 && !loadError ? (
            <PlacementEmptyState
              title="No assessments yet"
              description="Create an assessment, add participants, then record results."
              actionHint='Use "Create assessment" to start a Draft round.'
            />
          ) : null}

          {assessments.length > 0 ? (
            <div className="issm-placements-directory">
              <IssmDataTable
                tableId="placement-assessments"
                rows={orderedAssessments}
                columns={assessmentColumns}
                getRowKey={(row) => row.id}
                emptyMessage="No assessments yet"
                searchPlaceholder="Search assessments…"
                tableClassName="min-w-[780px]"
                renderRow={(row) => {
                  const maxMarks = formatMarks(row.max_marks);
                  const qualifying = formatMarks(row.qualifying_marks);
                  const marksLabel =
                    maxMarks != null || qualifying != null
                      ? [
                          maxMarks != null ? `Max ${maxMarks}` : null,
                          qualifying != null ? `Qualify ${qualifying}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : "—";
                  return (
                    <>
                      <td className={PLACEMENT_TD}>
                        <span className={selected?.id === row.id ? "font-semibold" : undefined}>
                          {row.name}
                        </span>
                      </td>
                      <td className={PLACEMENT_TD}>
                        {PLACEMENT_ASSESSMENT_TYPE_LABELS[row.assessment_type]}
                      </td>
                      <td className={PLACEMENT_TD}>
                        {PLACEMENT_ASSESSMENT_MODE_LABELS[row.assessment_mode]}
                      </td>
                      <td className={PLACEMENT_TD}>
                        {PLACEMENT_ASSESSMENT_SCORING_MODE_LABELS[row.scoring_mode]}
                      </td>
                      <td className={PLACEMENT_TD}>{marksLabel}</td>
                      <td className={PLACEMENT_TD}>
                        <PlacementAssessmentStatusBadge status={row.status} />
                      </td>
                      <td className={PLACEMENT_TD}>
                        <Button size="sm" variant="outline" className={PLACEMENT_ROW_ACTION} asChild>
                          <Link href={`${basePath}/${driveId}/assessments?assessmentId=${row.id}`}>
                            Manage
                          </Link>
                        </Button>
                      </td>
                    </>
                  );
                }}
              />
            </div>
          ) : null}

        </CardContent>
      </Card>

      {showCreate ? (
        <CreateAssessmentModal
          driveId={driveId}
          configured={configured}
          onClose={() => setShowCreate(false)}
          onSuccess={(message) => {
            setCreateNotice(message);
            setShowCreate(false);
          }}
        />
      ) : null}

      {selected ? (
        <SelectedAssessmentPanel
          driveId={driveId}
          assessment={selected}
          participants={participants}
          resultsByStudent={resultsByStudent}
          canPublish={canPublish}
          timeZone={timeZone}
          selectedParticipant={selectedParticipant}
          existingResult={existingResult}
          onSelectStudent={setSelectedStudentId}
        />
      ) : null}
    </div>
  );
}

function CreateAssessmentModal({
  driveId,
  configured,
  onClose,
  onSuccess,
}: {
  driveId: string;
  configured: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementAssessmentAction(formData),
    null,
  );
  useActionResultToast(result);

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title="Create assessment"
      description="New assessments start as Draft."
      size="md"
      onClose={onClose}
    >
      <form data-issm-confirm="save" action={formAction} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="driveId" value={driveId} />
        <div className="sm:col-span-2 space-y-1">
          <label className="text-sm font-medium">Name</label>
          <Input name="name" required minLength={2} maxLength={160} />
          <FieldError result={result} name="name" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Type</label>
          <select
            name="assessmentType"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            defaultValue="APTITUDE"
          >
            {PLACEMENT_ASSESSMENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {PLACEMENT_ASSESSMENT_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Mode</label>
          <select
            name="assessmentMode"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            defaultValue="OFFLINE"
          >
            {PLACEMENT_ASSESSMENT_MODES.map((value) => (
              <option key={value} value={value}>
                {PLACEMENT_ASSESSMENT_MODE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Scoring</label>
          <select
            name="scoringMode"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            defaultValue="NUMERIC"
          >
            {PLACEMENT_ASSESSMENT_SCORING_MODES.map((value) => (
              <option key={value} value={value}>
                {PLACEMENT_ASSESSMENT_SCORING_MODE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Scheduled at</label>
          <Input name="scheduledAt" type="datetime-local" />
          <FieldError result={result} name="scheduledAt" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Max marks</label>
          <Input name="maxMarks" type="number" min={0} step="0.01" />
          <FieldError result={result} name="maxMarks" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Qualifying marks</label>
          <Input name="qualifyingMarks" type="number" min={0} step="0.01" />
          <FieldError result={result} name="qualifyingMarks" />
        </div>
        <div className="sm:col-span-2 space-y-1">
          <label className="text-sm font-medium">Instructions</label>
          <textarea
            name="instructions"
            rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
        </div>
        {result && !result.ok ? (
          <div className="sm:col-span-2">
            <PlacementFeedback ok={false} message={result.message} />
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <PlacementModalFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !configured} loading={pending} loadingLabel="Creating...">
              Create assessment
            </Button>
          </PlacementModalFooter>
        </div>
      </form>
    </PlacementModal>
  );
}

function SelectedAssessmentPanel({
  driveId,
  assessment,
  participants,
  resultsByStudent,
  canPublish,
  timeZone,
  selectedParticipant,
  existingResult,
  onSelectStudent,
}: {
  driveId: string;
  assessment: PlacementAssessmentListItem;
  participants: PlacementAssessmentParticipant[];
  resultsByStudent: Map<string, PlacementAssessmentResult>;
  canPublish: boolean;
  timeZone: string | null;
  selectedParticipant: PlacementAssessmentParticipant | null;
  existingResult: PlacementAssessmentResult | null;
  onSelectStudent: (studentId: string | null) => void;
}) {
  const status = assessment.status;
  const nextStatuses = ALLOWED_ASSESSMENT_TRANSITIONS[status];
  const setupTransitions = nextStatuses.filter((next) => next !== "RESULTS_PUBLISHED");
  const canPublishTransition = nextStatuses.includes("RESULTS_PUBLISHED");
  const canEnter = canEnterAssessmentResults(status);
  const canGenerate = canGenerateAssessmentParticipants(status);
  const primaryNext = setupTransitions.find((next) => next !== "CANCELLED") ?? null;
  const [resultNotice, setResultNotice] = useState<string | null>(null);
  let qualified = 0;
  let notQualified = 0;
  let pending = 0;
  for (const participant of participants) {
    const outcome = resultsByStudent.get(participant.student_id)?.outcome;
    if (outcome === "QUALIFIED") qualified += 1;
    else if (outcome === "NOT_QUALIFIED") notQualified += 1;
    else pending += 1;
  }

  const orderedParticipants = useMemo(
    () =>
      participants.slice().sort((left, right) => {
        const leftLabel = `${left.student_profiles?.register_number ?? ""} ${left.student_profiles?.full_name ?? ""}`;
        const rightLabel = `${right.student_profiles?.register_number ?? ""} ${right.student_profiles?.full_name ?? ""}`;
        return compareTextThenId(leftLabel, rightLabel, left.id, right.id);
      }),
    [participants],
  );
  const participantColumns = useMemo<IssmDataTableColumn<PlacementAssessmentParticipant>[]>(
    () => [
      {
        key: "register",
        label: "Register no.",
        getValue: (row) => row.student_profiles?.register_number ?? "",
      },
      {
        key: "student",
        label: "Student",
        getValue: (row) => row.student_profiles?.full_name ?? "",
      },
      {
        key: "source",
        label: "Source",
        getValue: (row) => PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCE_LABELS[row.source],
      },
      {
        key: "score",
        label: "Score",
        getValue: (row) => {
          const result = resultsByStudent.get(row.student_id);
          if (!result) return "Not entered";
          return result.score != null ? String(result.score) : "";
        },
      },
      {
        key: "outcome",
        label: "Outcome",
        getValue: (row) => resultsByStudent.get(row.student_id)?.outcome ?? "",
      },
      { key: "action", label: "Action", sortable: false, getValue: () => "" },
    ],
    [resultsByStudent],
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{assessment.name}</CardTitle>
            <PlacementAssessmentStatusBadge status={status} />
          </div>
          <p className="text-sm text-[var(--issm-navy)]">
            {participants.length} {participants.length === 1 ? "participant" : "participants"} · {qualified} qualified · {notQualified} not qualified
            · {pending} pending
          </p>
          <CardDescription>
            {PLACEMENT_ASSESSMENT_TYPE_LABELS[assessment.assessment_type]} ·{" "}
            {PLACEMENT_ASSESSMENT_MODE_LABELS[assessment.assessment_mode]}
            {assessment.scheduled_at
              ? ` · ${formatDriveDateTime(assessment.scheduled_at, timeZone)}`
              : ""}
          </CardDescription>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Setup"
            description="Move this assessment forward when the current step is done."
          />
        </CardHeader>
        <CardContent className="space-y-4">
          {primaryNext ? (
            <p className="text-sm text-[var(--issm-muted)]">
              Next step:{" "}
              <span className="font-medium text-[var(--issm-navy)]">
                {transitionLabel(primaryNext)}
              </span>
            </p>
          ) : setupTransitions.length === 0 && !canPublishTransition ? (
            <p className="text-sm text-[var(--issm-muted)]">
              No further setup transitions are available for this status.
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {setupTransitions.map((next) => {
              if (next === "CANCELLED") {
                return (
                  <CancelAssessmentButton
                    key={next}
                    driveId={driveId}
                    assessmentId={assessment.id}
                    expectedStatus={status}
                  />
                );
              }
              return (
                <TransitionAssessmentButton
                  key={next}
                  driveId={driveId}
                  assessmentId={assessment.id}
                  expectedStatus={status}
                  nextStatus={next}
                  label={transitionLabel(next)}
                  confirmMessage={transitionConfirm(next)}
                  emphasized={next === primaryNext}
                />
              );
            })}
          </div>

          {status === "DRAFT" ? (
            <p className="text-sm text-muted-foreground">
              Draft defaults use scheduled time
              {assessment.scheduled_at && timeZone
                ? `: ${toDateTimeLocalValue(assessment.scheduled_at, timeZone)}`
                : "."}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Participants"
            description="Generate from REGISTERED drive students or PRESENT attendance."
          />
        </CardHeader>
        <CardContent className="space-y-4">
          {resultNotice ? <PlacementFeedback ok message={resultNotice} /> : null}
          <GenerateParticipantsForm
            driveId={driveId}
            assessmentId={assessment.id}
            disabled={!canGenerate}
          />
          {participants.length === 0 ? (
            <PlacementEmptyState
              title="No participants yet"
              description="Generate participants from registered students or present attendance before entering results."
              actionHint={
                canGenerate
                  ? "Choose a source and generate participants."
                  : "Participants can be generated once this assessment reaches a valid status."
              }
            />
          ) : (
            <div className="issm-placements-directory">
              <IssmDataTable
                tableId="placement-assessment-participants"
                rows={orderedParticipants}
                columns={participantColumns}
                getRowKey={(row) => row.id}
                emptyMessage="No participants yet"
                searchPlaceholder="Search register or student…"
                tableClassName="min-w-[720px]"
                renderRow={(row) => {
                  const result = resultsByStudent.get(row.student_id) ?? null;
                  return (
                    <>
                      <td className={PLACEMENT_TD}>
                        {row.student_profiles?.register_number || "—"}
                      </td>
                      <td className={PLACEMENT_TD}>
                        {row.student_profiles?.full_name || "—"}
                      </td>
                      <td className={PLACEMENT_TD}>
                        {PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCE_LABELS[row.source]}
                      </td>
                      <td className={PLACEMENT_TD}>
                        {result
                          ? result.score != null
                            ? String(result.score)
                            : "—"
                          : "Not entered"}
                      </td>
                      <td className={PLACEMENT_TD}>
                        {result ? (
                          <PlacementAssessmentOutcomeBadge outcome={result.outcome} />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className={PLACEMENT_TD}>
                        <Button
                          size="sm"
                          variant="outline"
                          className={PLACEMENT_ROW_ACTION}
                          disabled={!canEnter}
                          onClick={() => {
                            setResultNotice(null);
                            onSelectStudent(row.student_id);
                          }}
                        >
                          {result ? "Correct" : "Enter"}
                        </Button>
                      </td>
                    </>
                  );
                }}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Results"
            description="Enter or correct scores and outcomes separately. A score of 0 is a valid mark, not attendance."
          />
        </CardHeader>
        <CardContent className="space-y-4">
          {!canEnter ? (
            <p className="text-sm text-[var(--issm-muted)]">
              Results can be entered when the assessment is Completed or Results draft.
            </p>
          ) : (
            <p className="text-sm text-[var(--issm-muted)]">
              Use Enter or Correct next to a participant above to record an individual result.
            </p>
          )}

          {canEnter ? (
            <CsvImportForm driveId={driveId} assessmentId={assessment.id} />
          ) : null}
        </CardContent>
      </Card>

      {selectedParticipant && canEnter ? (
        <ResultEntryModal
          driveId={driveId}
          assessmentId={assessment.id}
          participant={selectedParticipant}
          existing={existingResult}
          scoringMode={assessment.scoring_mode}
          onClose={() => onSelectStudent(null)}
          onSuccess={(message) => {
            setResultNotice(message);
            onSelectStudent(null);
          }}
        />
      ) : null}

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Publication"
            description="Publish final results to students when the draft is ready."
          />
        </CardHeader>
        <CardContent className="space-y-3">
          {canPublishTransition ? (
            canPublish ? (
              <TransitionAssessmentButton
                driveId={driveId}
                assessmentId={assessment.id}
                expectedStatus={status}
                nextStatus="RESULTS_PUBLISHED"
                label={transitionLabel("RESULTS_PUBLISHED")}
                confirmMessage={transitionConfirm("RESULTS_PUBLISHED")}
                emphasized
              />
            ) : (
              <div
                className="rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-[var(--issm-navy)]"
                role="status"
              >
                Final publication to students requires Placement Head.
              </div>
            )
          ) : status === "RESULTS_PUBLISHED" ? (
            <p className="text-sm text-[var(--issm-muted)]">
              Results have already been published to students.
            </p>
          ) : (
            <p className="text-sm text-[var(--issm-muted)]">
              Publication becomes available after opening a results draft.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function transitionLabel(next: PlacementAssessmentStatus) {
  switch (next) {
    case "SCHEDULED":
      return "Schedule";
    case "COMPLETED":
      return "Mark completed";
    case "RESULTS_DRAFT":
      return "Open results draft";
    case "RESULTS_PUBLISHED":
      return "Publish results";
    default:
      return next.replaceAll("_", " ");
  }
}

function transitionConfirm(next: PlacementAssessmentStatus) {
  switch (next) {
    case "SCHEDULED":
      return "Schedule this assessment?";
    case "COMPLETED":
      return "Mark this assessment as completed?";
    case "RESULTS_DRAFT":
      return "Open results draft for this assessment?";
    case "RESULTS_PUBLISHED":
      return "Publish results to students? This cannot be undone from this screen.";
    default:
      return "Continue?";
  }
}

function TransitionAssessmentButton({
  driveId,
  assessmentId,
  expectedStatus,
  nextStatus,
  label,
  confirmMessage,
  emphasized = false,
}: {
  driveId: string;
  assessmentId: string;
  expectedStatus: PlacementAssessmentStatus;
  nextStatus: PlacementAssessmentStatus;
  label: string;
  confirmMessage: string;
  emphasized?: boolean;
}) {
  return (
    <PlacementConfirmActionButton
      label={label}
      title={label}
      message={confirmMessage}
      fields={{
        driveId,
        id: assessmentId,
        expectedStatus,
        nextStatus,
      }}
      action={transitionPlacementAssessmentAction}
      submitLabel={label}
      triggerVariant={
        emphasized || nextStatus === "RESULTS_PUBLISHED" ? "default" : "outline"
      }
    />
  );
}

function CancelAssessmentButton({
  driveId,
  assessmentId,
  expectedStatus,
}: {
  driveId: string;
  assessmentId: string;
  expectedStatus: PlacementAssessmentStatus;
}) {
  return (
    <PlacementConfirmActionButton
      label="Cancel assessment"
      title="Cancel assessment"
      message="Cancelling permanently stops this assessment round. Provide a reason for the record."
      fields={{
        driveId,
        id: assessmentId,
        expectedStatus,
        nextStatus: "CANCELLED",
      }}
      action={transitionPlacementAssessmentAction}
      submitLabel="Confirm cancellation"
      destructive
      triggerVariant="outline"
      triggerClassName="border-[var(--issm-danger)]/40 text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/10"
    >
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Cancellation reason</span>
        <textarea
          name="reason"
          required
          minLength={3}
          rows={3}
          placeholder="Why is this assessment cancelled?"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
      </label>
    </PlacementConfirmActionButton>
  );
}

function GenerateParticipantsForm({
  driveId,
  assessmentId,
  disabled,
}: {
  driveId: string;
  assessmentId: string;
  disabled: boolean;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      generatePlacementAssessmentParticipantsAction(formData),
    null,
  );
  useActionResultToast(result);

  return (
    <form data-issm-confirm="save" action={formAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="driveId" value={driveId} />
      <input type="hidden" name="assessmentId" value={assessmentId} />
      <div className="space-y-1">
        <label className="text-sm font-medium">Source</label>
        <select
          name="source"
          defaultValue="REGISTERED"
          disabled={disabled || pending}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          {PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCES.map((value) => (
            <option key={value} value={value}>
              {PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCE_LABELS[value]}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" disabled={disabled || pending} loading={pending} loadingLabel="Generating...">
        Generate participants
      </Button>
      {result ? <PlacementFeedback ok={result.ok} message={result.message} /> : null}
    </form>
  );
}

function ResultEntryModal({
  driveId,
  assessmentId,
  participant,
  existing,
  scoringMode,
  onClose,
  onSuccess,
}: {
  driveId: string;
  assessmentId: string;
  participant: PlacementAssessmentParticipant;
  existing: PlacementAssessmentResult | null;
  scoringMode: PlacementAssessmentListItem["scoring_mode"];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      upsertPlacementAssessmentResultAction(formData),
    null,
  );
  useActionResultToast(result);

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title={existing ? "Correct result" : "Enter result"}
      description={`${participant.student_profiles?.register_number || "Student"} · ${
        participant.student_profiles?.full_name || "—"
      }`}
      size="md"
      onClose={onClose}
    >
      <form data-issm-confirm="save" action={formAction} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="assessmentId" value={assessmentId} />
        <input type="hidden" name="studentId" value={participant.student_id} />
        {scoringMode === "NUMERIC" ? (
          <div className="space-y-1">
            <label className="text-sm font-medium">Score</label>
            <Input
              name="score"
              type="number"
              min={0}
              step="0.01"
              defaultValue={existing?.score == null ? "" : String(existing.score)}
            />
            <p className="text-xs text-[var(--issm-muted)]">
              Score and outcome are independent. A score of 0 does not mean the student was
              absent.
            </p>
            <FieldError result={result} name="score" />
          </div>
        ) : (
          <input type="hidden" name="score" value="" />
        )}
        <div className="space-y-1">
          <label className="text-sm font-medium">Outcome</label>
          <select
            name="outcome"
            defaultValue={
              (existing?.outcome as PlacementAssessmentOutcome | undefined) ?? "RESULT_PENDING"
            }
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            {PLACEMENT_ASSESSMENT_OUTCOMES.map((value) => (
              <option key={value} value={value}>
                {PLACEMENT_ASSESSMENT_OUTCOME_LABELS[value]}
              </option>
            ))}
          </select>
          {existing ? (
            <div className="pt-1">
              <PlacementAssessmentOutcomeBadge outcome={existing.outcome} />
            </div>
          ) : null}
        </div>
        {existing ? (
          <div className="sm:col-span-2 space-y-1">
            <label className="text-sm font-medium">Correction reason</label>
            <Input name="reason" required minLength={3} maxLength={500} />
            <FieldError result={result} name="reason" />
          </div>
        ) : null}
        {result && !result.ok ? (
          <div className="sm:col-span-2">
            <PlacementFeedback ok={false} message={result.message} />
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <PlacementModalFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending} loading={pending} loadingLabel="Saving...">
              Save result
            </Button>
          </PlacementModalFooter>
        </div>
      </form>
    </PlacementModal>
  );
}

function CsvImportForm({
  driveId,
  assessmentId,
}: {
  driveId: string;
  assessmentId: string;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementAssessmentImportActionResult | null, formData: FormData) =>
      bulkImportPlacementAssessmentResultsAction(formData),
    null,
  );
  useActionResultToast(result);

  return (
    <div className="rounded-md border border-dashed border-[var(--issm-line)] p-4">
      <PlacementSectionHeading
        title="Import results CSV"
        description="Columns: register_number or student_id, optional score, optional outcome."
      />
      <form data-issm-confirm="save" action={formAction} className="mt-3 space-y-3">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="assessmentId" value={assessmentId} />
        <textarea
          name="csvText"
          required
          rows={8}
          placeholder={"register_number,score,outcome\n21CS001,78,QUALIFIED"}
          className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
        />
        <Button type="submit" disabled={pending} loading={pending} loadingLabel="Importing...">
          Import CSV
        </Button>
        {result ? (
          <div className="space-y-2">
            <PlacementFeedback ok={result.ok} message={result.message} />
            {result.ok && result.errors.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                {result.errors.slice(0, 20).map((error) => (
                  <li key={`${error.row}-${error.message}`}>
                    Row {error.row}: {error.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </form>
    </div>
  );
}
