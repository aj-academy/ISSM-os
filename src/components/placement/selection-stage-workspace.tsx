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
  PLACEMENT_DRIVE_STATUS_LABELS,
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
  type PlacementDriveStatus,
  type PlacementSelectionCandidate,
  type PlacementSelectionDecision,
  type PlacementSelectionStageListItem,
  type PlacementSelectionStageStatus,
} from "@/types/placement";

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

export function SelectionStageWorkspace({
  drive,
  stages,
  selectedStageId,
  candidates,
  decisions,
  configured,
  loadError,
  canPublish,
  timeZone,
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
  const driveStatus = String(drive.status) as PlacementDriveStatus;
  const selected =
    stages.find((row) => row.id === selectedStageId) ?? stages[0] ?? null;
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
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

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {String(drive.drive_code)} — {String(drive.title)}
          </CardTitle>
          <CardDescription>
            {companyLabel(drive)} · {PLACEMENT_DRIVE_STATUS_LABELS[driveStatus] ?? driveStatus}
            {timeZone ? ` · ${timeZone}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <Link href={basePath} className="underline">
            Back to drives
          </Link>
          {" · "}
          Configurable shortlist / GD / round tracking. Interview scheduling is Phase 8.
        </CardContent>
      </Card>

      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load selection stages</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Selection pipeline</CardTitle>
            <CardDescription>Ordered stages for this drive.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {configured && stages.length === 0 && !loadError ? (
              <p className="text-sm text-muted-foreground">No selection stages yet.</p>
            ) : null}
            {stages.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="py-2 pr-2">#</th>
                      <th className="py-2 pr-2">Stage</th>
                      <th className="py-2 pr-2">Type</th>
                      <th className="py-2 pr-2">Status</th>
                      <th className="py-2">Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stages.map((row) => (
                      <tr key={row.id} className="border-b border-border/60">
                        <td className="py-2 pr-2">{row.sequence_no}</td>
                        <td className="py-2 pr-2">{row.display_name}</td>
                        <td className="py-2 pr-2">
                          {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[row.stage_type]}
                        </td>
                        <td className="py-2 pr-2">
                          {PLACEMENT_SELECTION_STAGE_STATUS_LABELS[row.status]}
                        </td>
                        <td className="py-2">
                          <Link
                            href={`${basePath}/${driveId}/selection-stages?stageId=${row.id}`}
                            className="underline"
                          >
                            Manage
                          </Link>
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
            <CardTitle>Create stage</CardTitle>
            <CardDescription>New stages start as Draft.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={createAction} className="grid gap-3">
              <input type="hidden" name="driveId" value={driveId} />
              <label className="grid gap-1 text-sm">
                Display name
                <Input name="displayName" required minLength={2} maxLength={160} />
                <FieldError result={createResult} name="displayName" />
              </label>
              <label className="grid gap-1 text-sm">
                Stage type
                <select name="stageType" className="rounded-md border px-3 py-2" defaultValue="SHORTLIST">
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
                  defaultValue={String((stages[stages.length - 1]?.sequence_no ?? 0) + 1)}
                />
                <FieldError result={createResult} name="sequenceNo" />
              </label>
              <label className="grid gap-1 text-sm">
                Mode (optional)
                <select name="stageMode" className="rounded-md border px-3 py-2" defaultValue="">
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
                <textarea name="instructions" className="min-h-20 rounded-md border px-3 py-2" />
              </label>
              {createResult && !createResult.ok ? (
                <p className="text-sm text-destructive">{createResult.message}</p>
              ) : null}
              {createResult?.ok ? (
                <p className="text-sm text-emerald-700">{createResult.message}</p>
              ) : null}
              <Button type="submit" disabled={!configured || createPending}>
                {createPending ? "Creating…" : "Create stage"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {selected ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                {selected.display_name}{" "}
                <span className="text-sm font-normal text-muted-foreground">
                  ({PLACEMENT_SELECTION_STAGE_STATUS_LABELS[selected.status]})
                </span>
              </CardTitle>
              <CardDescription>
                {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[selected.stage_type]} · sequence{" "}
                {selected.sequence_no}
                {selected.stage_mode
                  ? ` · ${PLACEMENT_SELECTION_STAGE_MODE_LABELS[selected.stage_mode]}`
                  : ""}
                {selected.venue ? ` · ${selected.venue}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form action={transitionAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="driveId" value={driveId} />
                <input type="hidden" name="id" value={selected.id} />
                <input type="hidden" name="expectedStatus" value={selected.status} />
                <label className="grid gap-1 text-sm">
                  Next status
                  <select
                    name="nextStatus"
                    className="rounded-md border px-3 py-2"
                    disabled={nextStatuses.length === 0}
                    defaultValue={nextStatuses[0] ?? ""}
                  >
                    {nextStatuses.map((status) => (
                      <option key={status} value={status}>
                        {PLACEMENT_SELECTION_STAGE_STATUS_LABELS[status as PlacementSelectionStageStatus]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  Reason (required to cancel)
                  <Input name="reason" maxLength={500} />
                </label>
                <Button type="submit" disabled={nextStatuses.length === 0 || transitionPending}>
                  {transitionPending ? "Updating…" : "Transition"}
                </Button>
              </form>
              {!canPublish ? (
                <p className="text-xs text-muted-foreground">
                  Final publication to students requires Placement Head.
                </p>
              ) : null}
              {transitionResult && !transitionResult.ok ? (
                <p className="text-sm text-destructive">{transitionResult.message}</p>
              ) : null}
              {transitionResult?.ok ? (
                <p className="text-sm text-emerald-700">{transitionResult.message}</p>
              ) : null}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Candidate pool</CardTitle>
                <CardDescription>
                  Generate from registered / present / Phase 6 qualified / previous stage.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <form action={generateAction} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="driveId" value={driveId} />
                  <input type="hidden" name="stageId" value={selected.id} />
                  <label className="grid gap-1 text-sm">
                    Source
                    <select
                      name="source"
                      className="rounded-md border px-3 py-2"
                      defaultValue="REGISTERED"
                      disabled={!canGenerateSelectionCandidates(selected.status)}
                    >
                      {PLACEMENT_SELECTION_CANDIDATE_SOURCES.filter(
                        (source) => source !== "COMPANY_SHORTLIST",
                      ).map((source) => (
                        <option key={source} value={source}>
                          {PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS[source]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1 text-sm">
                    Assessment id (for Phase 6 qualified)
                    <Input name="sourceRefId" placeholder="uuid" />
                  </label>
                  <Button
                    type="submit"
                    disabled={!canGenerateSelectionCandidates(selected.status) || generatePending}
                  >
                    {generatePending ? "Generating…" : "Generate"}
                  </Button>
                </form>
                {generateResult && !generateResult.ok ? (
                  <p className="text-sm text-destructive">{generateResult.message}</p>
                ) : null}
                {generateResult?.ok ? (
                  <p className="text-sm text-emerald-700">{generateResult.message}</p>
                ) : null}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left">
                        <th className="py-2 pr-2">Student</th>
                        <th className="py-2 pr-2">Source</th>
                        <th className="py-2 pr-2">GD group</th>
                        <th className="py-2">Decision</th>
                      </tr>
                    </thead>
                    <tbody>
                      {candidates.map((row) => {
                        const decision = decisionsByStudent.get(row.student_id);
                        return (
                          <tr key={row.id} className="border-b border-border/60">
                            <td className="py-2 pr-2">
                              <button
                                type="button"
                                className="underline"
                                onClick={() => setSelectedStudentId(row.student_id)}
                              >
                                {row.student_profiles?.register_number ?? row.student_id}
                              </button>
                              <div className="text-xs text-muted-foreground">
                                {row.student_profiles?.full_name ?? ""}
                              </div>
                            </td>
                            <td className="py-2 pr-2">
                              {PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS[row.source]}
                            </td>
                            <td className="py-2 pr-2">{row.gd_group_code ?? "—"}</td>
                            <td className="py-2">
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
                  {candidates.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No candidates yet.</p>
                  ) : null}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Decision entry</CardTitle>
                <CardDescription>Manual update for the selected candidate.</CardDescription>
              </CardHeader>
              <CardContent>
                <form action={decisionAction} className="grid gap-3">
                  <input type="hidden" name="driveId" value={driveId} />
                  <input type="hidden" name="stageId" value={selected.id} />
                  <label className="grid gap-1 text-sm">
                    Student id
                    <Input
                      name="studentId"
                      required
                      value={selectedCandidate?.student_id ?? ""}
                      onChange={(event) => setSelectedStudentId(event.target.value || null)}
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    Decision
                    <select
                      name="decision"
                      className="rounded-md border px-3 py-2"
                      defaultValue={existingDecision?.decision ?? "PENDING"}
                      disabled={!canEnterSelectionDecisions(selected.status)}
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
                    disabled={!canEnterSelectionDecisions(selected.status) || decisionPending}
                  >
                    {decisionPending ? "Saving…" : "Save decision"}
                  </Button>
                  {decisionResult && !decisionResult.ok ? (
                    <p className="text-sm text-destructive">{decisionResult.message}</p>
                  ) : null}
                  {decisionResult?.ok ? (
                    <p className="text-sm text-emerald-700">{decisionResult.message}</p>
                  ) : null}
                  {existingDecision ? (
                    <p className="text-xs text-muted-foreground">
                      Current: {PLACEMENT_SELECTION_DECISION_LABELS[existingDecision.decision]}
                      {existingDecision.correction_reason
                        ? ` · corrected: ${existingDecision.correction_reason}`
                        : ""}
                    </p>
                  ) : null}
                </form>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Bulk import</CardTitle>
              <CardDescription>
                CSV: register_number,decision,gd_group_code,remarks
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={importAction} className="grid gap-3">
                <input type="hidden" name="driveId" value={driveId} />
                <input type="hidden" name="stageId" value={selected.id} />
                <textarea
                  name="csvText"
                  className="min-h-32 rounded-md border px-3 py-2 font-mono text-xs"
                  placeholder={"register_number,decision,gd_group_code\n21CS001,PROGRESSED,A"}
                  disabled={!canEnterSelectionDecisions(selected.status)}
                />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="allowCompanyShortlist" value="true" />
                  Allow company-shortlist create for unknown candidates
                </label>
                <Button
                  type="submit"
                  disabled={!canEnterSelectionDecisions(selected.status) || importPending}
                >
                  {importPending ? "Importing…" : "Import CSV"}
                </Button>
                {importResult && !importResult.ok ? (
                  <p className="text-sm text-destructive">{importResult.message}</p>
                ) : null}
                {importResult?.ok ? (
                  <div className="space-y-1 text-sm">
                    <p className="text-emerald-700">{importResult.message}</p>
                    {importResult.errors.slice(0, 8).map((err) => (
                      <p key={`${err.row}-${err.message}`} className="text-destructive">
                        Row {err.row}: {err.message}
                      </p>
                    ))}
                  </div>
                ) : null}
              </form>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
