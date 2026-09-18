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
import { toDateTimeLocalValue } from "@/lib/placement/drive-lifecycle";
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
  PLACEMENT_ASSESSMENT_STATUS_LABELS,
  PLACEMENT_ASSESSMENT_TYPE_LABELS,
  PLACEMENT_ASSESSMENT_TYPES,
  PLACEMENT_DRIVE_STATUS_LABELS,
  type PlacementAssessmentListItem,
  type PlacementAssessmentOutcome,
  type PlacementAssessmentParticipant,
  type PlacementAssessmentResult,
  type PlacementAssessmentStatus,
  type PlacementDriveStatus,
} from "@/types/placement";
import {
  ALLOWED_ASSESSMENT_TRANSITIONS,
  canEnterAssessmentResults,
  canGenerateAssessmentParticipants,
} from "@/lib/placement/assessment-lifecycle";

type DriveRow = Record<string, unknown>;

function companyLabel(drive: DriveRow) {
  const nested = drive.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && rec.company_code && rec.company_name) {
    return `${String(rec.company_code)} — ${String(rec.company_name)}`;
  }
  return "—";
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
  const driveStatus = String(drive.status) as PlacementDriveStatus;
  const selected =
    assessments.find((row) => row.id === selectedAssessmentId) ?? assessments[0] ?? null;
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

  const [createResult, createAction, createPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      createPlacementAssessmentAction(formData),
    null,
  );

  return (
    <div className="space-y-6">
      <p>
        <Link href={basePath} className="text-sm text-primary underline-offset-4 hover:underline">
          Back to drives
        </Link>
        {" · "}
        <Link
          href={`${basePath}/${driveId}/attendance`}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          Attendance
        </Link>
        {" · "}
        <Link
          href={`${basePath}/${driveId}/registrations`}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          Registrations
        </Link>
      </p>

      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load assessments</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{String(drive.title ?? "Drive")}</CardTitle>
          <CardDescription>
            {String(drive.drive_code ?? "")} · {companyLabel(drive)} ·{" "}
            {PLACEMENT_DRIVE_STATUS_LABELS[driveStatus] ?? driveStatus}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Create assessments for this drive, generate participants from REGISTERED or PRESENT
          students, enter results, then publish when ready.
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assessments</CardTitle>
          <CardDescription>Drive-scoped assessment rounds and result workflow.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!configured ? (
            <p className="text-sm text-muted-foreground">Database is not configured.</p>
          ) : null}
          {configured && assessments.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">No assessments for this drive yet.</p>
          ) : null}
          {assessments.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Name</th>
                    <th className="px-2 py-2 font-medium">Type</th>
                    <th className="px-2 py-2 font-medium">Mode</th>
                    <th className="px-2 py-2 font-medium">Scoring</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {assessments.map((row) => (
                    <tr key={row.id} className="border-b">
                      <td className="px-2 py-2">{row.name}</td>
                      <td className="px-2 py-2">
                        {PLACEMENT_ASSESSMENT_TYPE_LABELS[row.assessment_type]}
                      </td>
                      <td className="px-2 py-2">
                        {PLACEMENT_ASSESSMENT_MODE_LABELS[row.assessment_mode]}
                      </td>
                      <td className="px-2 py-2">
                        {PLACEMENT_ASSESSMENT_SCORING_MODE_LABELS[row.scoring_mode]}
                      </td>
                      <td className="px-2 py-2">
                        {PLACEMENT_ASSESSMENT_STATUS_LABELS[row.status]}
                      </td>
                      <td className="px-2 py-2">
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`${basePath}/${driveId}/assessments?assessmentId=${row.id}`}>
                            Open
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create assessment</CardTitle>
          <CardDescription>New assessments start as Draft.</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={createAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="driveId" value={driveId} />
            <div className="sm:col-span-2 space-y-1">
              <label className="text-sm font-medium">Name</label>
              <Input name="name" required minLength={2} maxLength={160} />
              <FieldError result={createResult} name="name" />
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
              <FieldError result={createResult} name="scheduledAt" />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Max marks</label>
              <Input name="maxMarks" type="number" min={0} step="0.01" />
              <FieldError result={createResult} name="maxMarks" />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Qualifying marks</label>
              <Input name="qualifyingMarks" type="number" min={0} step="0.01" />
              <FieldError result={createResult} name="qualifyingMarks" />
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="text-sm font-medium">Instructions</label>
              <textarea
                name="instructions"
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={createPending || !configured}>
                {createPending ? "Creating..." : "Create assessment"}
              </Button>
              {createResult ? (
                <p
                  className={`mt-2 text-sm ${createResult.ok ? "text-emerald-700" : "text-destructive"}`}
                >
                  {createResult.message}
                </p>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>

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
  onSelectStudent: (studentId: string) => void;
}) {
  const status = assessment.status;
  const nextStatuses = ALLOWED_ASSESSMENT_TRANSITIONS[status];
  const canEnter = canEnterAssessmentResults(status);
  const canGenerate = canGenerateAssessmentParticipants(status);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{assessment.name}</CardTitle>
          <CardDescription>
            {PLACEMENT_ASSESSMENT_STATUS_LABELS[status]} ·{" "}
            {PLACEMENT_ASSESSMENT_TYPE_LABELS[assessment.assessment_type]} ·{" "}
            {PLACEMENT_ASSESSMENT_MODE_LABELS[assessment.assessment_mode]}
            {assessment.scheduled_at
              ? ` · ${new Date(assessment.scheduled_at).toLocaleString()}`
              : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {nextStatuses.map((next) => {
              if (next === "RESULTS_PUBLISHED" && !canPublish) return null;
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
          <CardTitle>Participants</CardTitle>
          <CardDescription>
            Generate from REGISTERED drive students or PRESENT attendance.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <GenerateParticipantsForm
            driveId={driveId}
            assessmentId={assessment.id}
            disabled={!canGenerate}
          />
          {participants.length === 0 ? (
            <p className="text-sm text-muted-foreground">No participants generated yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Register no.</th>
                    <th className="px-2 py-2 font-medium">Student</th>
                    <th className="px-2 py-2 font-medium">Source</th>
                    <th className="px-2 py-2 font-medium">Result</th>
                    <th className="px-2 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {participants.map((row) => {
                    const result = resultsByStudent.get(row.student_id) ?? null;
                    return (
                      <tr key={row.id} className="border-b">
                        <td className="px-2 py-2">
                          {row.student_profiles?.register_number || "—"}
                        </td>
                        <td className="px-2 py-2">{row.student_profiles?.full_name || "—"}</td>
                        <td className="px-2 py-2">
                          {PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCE_LABELS[row.source]}
                        </td>
                        <td className="px-2 py-2">
                          {result
                            ? `${PLACEMENT_ASSESSMENT_OUTCOME_LABELS[result.outcome]}${
                                result.score != null ? ` · ${result.score}` : ""
                              }`
                            : "Not entered"}
                        </td>
                        <td className="px-2 py-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!canEnter}
                            onClick={() => onSelectStudent(row.student_id)}
                          >
                            {result ? "Correct" : "Enter"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedParticipant && canEnter ? (
        <ResultEntryForm
          driveId={driveId}
          assessmentId={assessment.id}
          participant={selectedParticipant}
          existing={existingResult}
          scoringMode={assessment.scoring_mode}
        />
      ) : null}

      {canEnter ? (
        <CsvImportForm driveId={driveId} assessmentId={assessment.id} />
      ) : null}
    </>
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
      return PLACEMENT_ASSESSMENT_STATUS_LABELS[next];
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
}: {
  driveId: string;
  assessmentId: string;
  expectedStatus: PlacementAssessmentStatus;
  nextStatus: PlacementAssessmentStatus;
  label: string;
  confirmMessage: string;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      transitionPlacementAssessmentAction(formData),
    null,
  );

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm(confirmMessage)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="driveId" value={driveId} />
      <input type="hidden" name="id" value={assessmentId} />
      <input type="hidden" name="expectedStatus" value={expectedStatus} />
      <input type="hidden" name="nextStatus" value={nextStatus} />
      <Button size="sm" variant={nextStatus === "RESULTS_PUBLISHED" ? "default" : "outline"} type="submit" disabled={pending}>
        {pending ? "Working..." : label}
      </Button>
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </form>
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
  const [open, setOpen] = useState(false);
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      transitionPlacementAssessmentAction(formData),
    null,
  );

  if (!open) {
    return (
      <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(true)}>
        Cancel
      </Button>
    );
  }

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="driveId" value={driveId} />
      <input type="hidden" name="id" value={assessmentId} />
      <input type="hidden" name="expectedStatus" value={expectedStatus} />
      <input type="hidden" name="nextStatus" value="CANCELLED" />
      <textarea
        name="reason"
        required
        minLength={3}
        rows={3}
        placeholder="Cancellation reason"
        className="w-56 rounded-md border border-input bg-background px-3 py-2 text-sm"
      />
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={pending}>
          {pending ? "Working..." : "Confirm cancel"}
        </Button>
        <Button size="sm" variant="outline" type="button" onClick={() => setOpen(false)}>
          Back
        </Button>
      </div>
      {result && !result.ok ? <p className="text-xs text-destructive">{result.message}</p> : null}
    </form>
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

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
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
      <Button type="submit" disabled={disabled || pending}>
        {pending ? "Generating..." : "Generate participants"}
      </Button>
      {result ? (
        <p className={`text-sm ${result.ok ? "text-emerald-700" : "text-destructive"}`}>
          {result.message}
        </p>
      ) : null}
    </form>
  );
}

function ResultEntryForm({
  driveId,
  assessmentId,
  participant,
  existing,
  scoringMode,
}: {
  driveId: string;
  assessmentId: string;
  participant: PlacementAssessmentParticipant;
  existing: PlacementAssessmentResult | null;
  scoringMode: PlacementAssessmentListItem["scoring_mode"];
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      upsertPlacementAssessmentResultAction(formData),
    null,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{existing ? "Correct result" : "Enter result"}</CardTitle>
        <CardDescription>
          {participant.student_profiles?.register_number || "Student"} ·{" "}
          {participant.student_profiles?.full_name || "—"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="grid gap-3 sm:grid-cols-2">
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
              <FieldError result={result} name="score" />
            </div>
          ) : (
            <input type="hidden" name="score" value="" />
          )}
          <div className="space-y-1">
            <label className="text-sm font-medium">Outcome</label>
            <select
              name="outcome"
              defaultValue={(existing?.outcome as PlacementAssessmentOutcome | undefined) ?? "RESULT_PENDING"}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {PLACEMENT_ASSESSMENT_OUTCOMES.map((value) => (
                <option key={value} value={value}>
                  {PLACEMENT_ASSESSMENT_OUTCOME_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          {existing ? (
            <div className="sm:col-span-2 space-y-1">
              <label className="text-sm font-medium">Correction reason</label>
              <Input name="reason" required minLength={3} maxLength={500} />
              <FieldError result={result} name="reason" />
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving..." : "Save result"}
            </Button>
            {result ? (
              <p className={`mt-2 text-sm ${result.ok ? "text-emerald-700" : "text-destructive"}`}>
                {result.message}
              </p>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import results CSV</CardTitle>
        <CardDescription>
          Columns: register_number or student_id, optional score, optional outcome.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="driveId" value={driveId} />
          <input type="hidden" name="assessmentId" value={assessmentId} />
          <textarea
            name="csvText"
            required
            rows={8}
            placeholder={"register_number,score,outcome\n21CS001,78,QUALIFIED"}
            className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Importing..." : "Import CSV"}
          </Button>
          {result ? (
            <div className="space-y-2">
              <p className={`text-sm ${result.ok ? "text-emerald-700" : "text-destructive"}`}>
                {result.message}
              </p>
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
      </CardContent>
    </Card>
  );
}
