"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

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
import Link from "next/link";
import { Pencil } from "lucide-react";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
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
import {
  PlacementInterviewAppointmentStatusBadge,
  PlacementInterviewRecommendationBadge,
  PlacementInterviewSessionStatusBadge,
  PlacementSelectionDecisionBadge,
  PlacementSelectionStatusBadge,
} from "@/components/placement/placement-status-badge";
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
import { formatDriveDateTime, toDateTimeLocalValue } from "@/lib/placement/drive-lifecycle";
import {
  canOperatePlacementInterviews,
  canCorrectInterviewAttendance,
  canMarkInterviewAttendance,
  canTransitionInterviewSession,
  isInterviewCandidateSchedulable,
} from "@/lib/placement/interview-lifecycle";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { cn } from "@/lib/utils";
import {
  bulkSchedulePlacementInterviewAppointmentsAction,
  cancelPlacementInterviewAppointmentAction,
  correctPlacementInterviewAttendanceAction,
  createPlacementInterviewSessionAction,
  deletePlacementInterviewPanelistAction,
  deletePlacementInterviewSessionDraftAction,
  markPlacementInterviewAttendanceAction,
  reschedulePlacementInterviewAppointmentAction,
  schedulePlacementInterviewAppointmentAction,
  transitionPlacementInterviewSessionAction,
  updatePlacementInterviewSessionDraftAction,
  upsertPlacementInterviewFeedbackAction,
  upsertPlacementInterviewPanelistAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_INTERVIEW_MODE_LABELS,
  PLACEMENT_INTERVIEW_MODES,
  PLACEMENT_INTERVIEW_PANELIST_TYPE_LABELS,
  PLACEMENT_INTERVIEW_PANELIST_TYPES,
  PLACEMENT_INTERVIEW_RECOMMENDATION_LABELS,
  PLACEMENT_INTERVIEW_RECOMMENDATIONS,
  PLACEMENT_SELECTION_DECISION_LABELS,
  PLACEMENT_SELECTION_STAGE_STATUS_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  type PlacementInterviewAppointment,
  type PlacementInterviewMode,
  type PlacementInterviewPanelist,
  type PlacementInterviewSession,
  type PlacementSelectionCandidate,
  type PlacementSelectionDecision,
  type PlacementSelectionDecisionValue,
  type PlacementSelectionStageListItem,
} from "@/types/placement";

type DriveRow = Record<string, unknown>;

type ModalKind =
  | null
  | { kind: "create-session" }
  | { kind: "edit-session"; session: PlacementInterviewSession }
  | { kind: "cancel-session"; session: PlacementInterviewSession }
  | { kind: "panelist" }
  | { kind: "schedule" }
  | { kind: "bulk-schedule" }
  | { kind: "reschedule"; appointment: PlacementInterviewAppointment }
  | { kind: "cancel-appointment"; appointment: PlacementInterviewAppointment }
  | { kind: "correct-attendance"; appointment: PlacementInterviewAppointment }
  | { kind: "feedback"; appointment: PlacementInterviewAppointment };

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

function studentLabel(candidate: PlacementSelectionCandidate) {
  const profile = candidate.student_profiles;
  const register = profile?.register_number?.trim() || "—";
  const name = profile?.full_name?.trim() || "Student";
  return { register, name };
}

function appointmentStudentLabel(appointment: PlacementInterviewAppointment) {
  const profile = appointment.student_profiles;
  return {
    register: profile?.register_number?.trim() || "—",
    name: profile?.full_name?.trim() || "Student",
  };
}

function ModeFields({
  mode,
  defaults,
}: {
  mode: PlacementInterviewMode;
  defaults?: {
    venue?: string | null;
    meetingUrl?: string | null;
    joiningInstructions?: string | null;
  };
}) {
  if (mode === "IN_PERSON") {
    return (
      <label className="block space-y-1 sm:col-span-2">
        <span className="text-xs font-medium text-[var(--issm-navy)]">Venue</span>
        <Input name="venue" defaultValue={defaults?.venue ?? ""} className="h-9 text-sm" required />
      </label>
    );
  }
  if (mode === "ONLINE") {
    return (
      <label className="block space-y-1 sm:col-span-2">
        <span className="text-xs font-medium text-[var(--issm-navy)]">Meeting URL</span>
        <Input
          name="meetingUrl"
          defaultValue={defaults?.meetingUrl ?? ""}
          className="h-9 text-sm"
          placeholder="https://"
          required
        />
      </label>
    );
  }
  return (
    <label className="block space-y-1 sm:col-span-2">
      <span className="text-xs font-medium text-[var(--issm-navy)]">Joining instructions</span>
      <textarea
        name="joiningInstructions"
        defaultValue={defaults?.joiningInstructions ?? ""}
        rows={3}
        required
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
      />
    </label>
  );
}

export function InterviewWorkspace({
  drive,
  stages,
  selectedStageId,
  sessions,
  selectedSessionId,
  panelists,
  appointments,
  candidates,
  decisions,
  configured,
  loadError,
  timeZone,
  basePath = PLACEMENTS_DRIVES,
}: {
  drive: DriveRow;
  stages: PlacementSelectionStageListItem[];
  selectedStageId: string | null;
  sessions: PlacementInterviewSession[];
  selectedSessionId: string | null;
  panelists: PlacementInterviewPanelist[];
  appointments: PlacementInterviewAppointment[];
  candidates: PlacementSelectionCandidate[];
  decisions: PlacementSelectionDecision[];
  configured: boolean;
  loadError?: string;
  timeZone: string | null;
  basePath?: string;
}) {
  const driveId = String(drive.id);
  const driveStatus = String(drive.status ?? "");
  const sortedStages = useMemo(
    () => [...stages].sort((a, b) => a.sequence_no - b.sequence_no),
    [stages],
  );
  const selectedStage =
    sortedStages.find((row) => row.id === selectedStageId) ?? sortedStages[0] ?? null;
  const router = useRouter();
  const selectedSession =
    sessions.find((row) => row.id === selectedSessionId) ??
    sessions.find((row) => row.status !== "CANCELLED") ??
    sessions[0] ??
    null;

  const [modal, setModal] = useState<ModalKind>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<PlacementInterviewMode>("ONLINE");
  const [editMode, setEditMode] = useState<PlacementInterviewMode>("ONLINE");
  const [showHistory, setShowHistory] = useState(false);

  const decisionsByStudent = useMemo(() => {
    const map = new Map<string, PlacementSelectionDecisionValue>();
    for (const row of decisions) {
      map.set(row.student_id, row.decision);
    }
    return map;
  }, [decisions]);

  const activeAppointments = useMemo(
    () => appointments.filter((row) => row.status !== "SUPERSEDED"),
    [appointments],
  );
  const historyAppointments = useMemo(
    () => appointments.filter((row) => row.status === "SUPERSEDED"),
    [appointments],
  );

  const scheduledStudentIds = useMemo(() => {
    const set = new Set<string>();
    for (const row of appointments) {
      if (row.status === "SCHEDULED") set.add(row.student_id);
    }
    return set;
  }, [appointments]);

  const schedulableCandidates = useMemo(() => {
    return candidates.filter((candidate) => {
      if (scheduledStudentIds.has(candidate.student_id)) return false;
      const decision = decisionsByStudent.get(candidate.student_id) ?? null;
      return isInterviewCandidateSchedulable(decision);
    });
  }, [candidates, decisionsByStudent, scheduledStudentIds]);

  const canOperate = selectedStage
    ? canOperatePlacementInterviews(selectedStage.status, driveStatus)
    : false;

  const interviewsHref = (stageId: string, sessionId?: string | null) => {
    const params = new URLSearchParams();
    params.set("stageId", stageId);
    if (sessionId) params.set("sessionId", sessionId);
    return `${basePath}/${driveId}/interviews?${params.toString()}`;
  };

  const [sessionResult, sessionAction, sessionPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => {
      const intent = String(formData.get("intent") ?? "create");
      if (intent === "update") return updatePlacementInterviewSessionDraftAction(formData);
      if (intent === "transition") return transitionPlacementInterviewSessionAction(formData);
      if (intent === "delete") return deletePlacementInterviewSessionDraftAction(formData);
      return createPlacementInterviewSessionAction(formData);
    },
    null,
  );

  const [panelResult, panelAction, panelPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => {
      const intent = String(formData.get("intent") ?? "upsert");
      if (intent === "delete") return deletePlacementInterviewPanelistAction(formData);
      return upsertPlacementInterviewPanelistAction(formData);
    },
    null,
  );

  const [appointmentResult, appointmentAction, appointmentPending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => {
      const intent = String(formData.get("intent") ?? "schedule");
      if (intent === "bulk") return bulkSchedulePlacementInterviewAppointmentsAction(formData);
      if (intent === "reschedule") return reschedulePlacementInterviewAppointmentAction(formData);
      if (intent === "cancel") return cancelPlacementInterviewAppointmentAction(formData);
      if (intent === "mark") return markPlacementInterviewAttendanceAction(formData);
      if (intent === "correct") return correctPlacementInterviewAttendanceAction(formData);
      if (intent === "feedback") return upsertPlacementInterviewFeedbackAction(formData);
      return schedulePlacementInterviewAppointmentAction(formData);
    },
    null,
  );

  const handleMutationSuccess = (message: string) => {
    setNotice(message);
    setModal(null);
  };

  const latestError =
    (sessionResult && !sessionResult.ok ? sessionResult.message : null) ||
    (panelResult && !panelResult.ok ? panelResult.message : null) ||
    (appointmentResult && !appointmentResult.ok ? appointmentResult.message : null);

  return (
    <div className="space-y-6 text-sm">
      <MutationSuccessWatcher result={sessionResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={panelResult} onSuccess={handleMutationSuccess} />
      <MutationSuccessWatcher result={appointmentResult} onSuccess={handleMutationSuccess} />
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load interviews</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {!configured ? (
        <PlacementEmptyState
          title="Database not configured"
          description="Interview sessions cannot be loaded or created until the database is configured."
        />
      ) : null}

      {notice ? <PlacementFeedback ok message={notice} /> : null}
      {latestError && modal ? null : latestError ? (
        <PlacementFeedback ok={false} message={latestError} />
      ) : null}

      <Card>
        <CardHeader className="space-y-3">
          <PlacementSectionHeading
            title="Interview operations"
            description="Operate interview sessions under an existing hiring round. Interview recommendation is advisory — selection decisions stay in Hiring rounds."
          />
        </CardHeader>
        <CardContent className="space-y-4">
          {sortedStages.length === 0 ? (
            <PlacementEmptyState
              title="No hiring rounds yet"
              description="Create a hiring round before scheduling interviews."
              actionHint="Open Hiring rounds to create the first round."
            />
          ) : (
            <>
              <div className="academic-filter-row flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="block min-w-0 flex-1 space-y-1">
                  <span className="text-xs font-medium text-[var(--issm-navy)]">
                    Hiring round
                  </span>
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={selectedStage?.id ?? ""}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (next) router.push(interviewsHref(next));
                    }}
                  >
                    {sortedStages.map((stage) => (
                      <option key={stage.id} value={stage.id}>
                        {stage.display_name} (
                        {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[stage.stage_type] ?? stage.stage_type}
                        ) — {PLACEMENT_SELECTION_STAGE_STATUS_LABELS[stage.status]}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedStage ? (
                  <div className="flex flex-wrap items-center gap-2 pb-0.5">
                    <PlacementSelectionStatusBadge status={selectedStage.status} />
                    <Button asChild size="compact" variant="secondary">
                      <Link
                        href={`${basePath}/${driveId}/selection-stages?stageId=${selectedStage.id}`}
                      >
                        Open selection decisions
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </div>

              {selectedStage ? (
                <PlacementSummaryStats
                  items={[
                    { label: "Stage", value: selectedStage.display_name },
                    {
                      label: "Type",
                      value:
                        PLACEMENT_SELECTION_STAGE_TYPE_LABELS[selectedStage.stage_type] ??
                        selectedStage.stage_type,
                    },
                    { label: "Needs scheduling", value: schedulableCandidates.length },
                    {
                      label: "Scheduled",
                      value: activeAppointments.filter((row) => row.status === "SCHEDULED").length,
                    },
                    {
                      label: "Completed",
                      value: activeAppointments.filter((row) => row.status === "COMPLETED").length,
                    },
                  ]}
                />
              ) : null}

              {!canOperate && selectedStage ? (
                <p className="text-xs text-[var(--issm-muted)]">
                  Interview operations are available only while the stage is Open or Results draft
                  and the drive is not Cancelled or Completed.
                </p>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {selectedStage ? (
        <Card>
          <CardHeader className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <PlacementSectionHeading
                title="Interview sessions"
                description="Each session is a sitting under this hiring round — not a separate interview round."
              />
              <Button
                type="button"
                size="compact"
                disabled={!configured || !canOperate}
                onClick={() => {
                  setNotice(null);
                  setCreateMode("ONLINE");
                  setModal({ kind: "create-session" });
                }}
              >
                Create session
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {sessions.length === 0 ? (
              <PlacementEmptyState
                title="No interview sessions"
                description="Create a session for this stage when you are ready to schedule candidates."
                actionHint={canOperate ? "Use Create session to add a Draft session." : undefined}
              />
            ) : (
              <PlacementTable minWidth={720}>
                  <thead>
                    <tr className={PLACEMENT_TR_HEAD}>
                      <th className={PLACEMENT_TH}>Session</th>
                      <th className={PLACEMENT_TH}>When</th>
                      <th className={PLACEMENT_TH}>Mode</th>
                      <th className={PLACEMENT_TH}>Status</th>
                      <th className={cn(PLACEMENT_TH_LAST, "text-right")}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((row) => {
                      const active = selectedSession?.id === row.id;
                      return (
                        <tr key={row.id} className={PLACEMENT_TR_BODY}>
                          <td className={PLACEMENT_TD}>
                            <Link
                              href={interviewsHref(selectedStage.id, row.id)}
                              className={cn(
                                "font-medium text-[var(--issm-navy)] hover:underline",
                                active && "underline",
                              )}
                            >
                              {row.title?.trim() || "Untitled session"}
                            </Link>
                          </td>
                          <td className={PLACEMENT_TD}>
                            <div>{formatDriveDateTime(row.starts_at, timeZone)}</div>
                            <div className="text-xs text-[var(--issm-muted)]">
                              to {formatDriveDateTime(row.ends_at, timeZone)}
                            </div>
                          </td>
                          <td className={PLACEMENT_TD}>
                            {PLACEMENT_INTERVIEW_MODE_LABELS[row.mode] ?? row.mode}
                          </td>
                          <td className={PLACEMENT_TD}>
                            <PlacementInterviewSessionStatusBadge status={row.status} />
                          </td>
                          <td className={cn(PLACEMENT_TD_LAST, "text-right")}>
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <Button asChild size="row" variant="outline" className={PLACEMENT_ROW_ACTION}>
                                <Link href={interviewsHref(selectedStage.id, row.id)}>Open</Link>
                              </Button>
                              {row.status === "DRAFT" && canOperate ? (
                                <>
                                  <Button
                                    type="button"
                                    size="row"
                                    variant="outline"
                                    className="h-9 w-9 p-0"
                                    title="Edit"
                                    aria-label="Edit session"
                                    onClick={() => {
                                      setEditMode(row.mode);
                                      setModal({ kind: "edit-session", session: row });
                                    }}
                                  >
                                    <Pencil className="h-4 w-4" aria-hidden />
                                  </Button>
                                  {canTransitionInterviewSession(row.status, "SCHEDULED") ? (
                                    <form action={sessionAction}>
                                      <input type="hidden" name="driveId" value={driveId} />
                                      <input type="hidden" name="intent" value="transition" />
                                      <input type="hidden" name="id" value={row.id} />
                                      <input type="hidden" name="expectedStatus" value="DRAFT" />
                                      <input type="hidden" name="nextStatus" value="SCHEDULED" />
                                      <Button
                                        type="submit"
                                        size="row"
                                        variant="outline"
                                        className={PLACEMENT_ROW_ACTION}
                                        disabled={sessionPending}
                                      >
                                        Schedule
                                      </Button>
                                    </form>
                                  ) : null}
                                </>
                              ) : null}
                              {canOperate &&
                              (row.status === "DRAFT" || row.status === "SCHEDULED") ? (
                                <PlacementMoreMenu label={`More actions for ${row.title?.trim() || "session"}`}>
                                  {row.status === "DRAFT" ? (
                                    <form action={sessionAction}>
                                      <input type="hidden" name="driveId" value={driveId} />
                                      <input type="hidden" name="intent" value="delete" />
                                      <input type="hidden" name="id" value={row.id} />
                                      <Button
                                        type="submit"
                                        size="row"
                                        variant="ghost"
                                        className={PLACEMENT_ROW_ACTION}
                                        disabled={sessionPending}
                                      >
                                        Delete draft
                                      </Button>
                                    </form>
                                  ) : null}
                                  <Button
                                    type="button"
                                    size="row"
                                    variant="ghost"
                                    className={PLACEMENT_ROW_ACTION}
                                    onClick={() => setModal({ kind: "cancel-session", session: row })}
                                  >
                                    Cancel
                                  </Button>
                                </PlacementMoreMenu>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </PlacementTable>
            )}
          </CardContent>
        </Card>
      ) : null}

      {selectedStage && selectedSession ? (
        <>
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <PlacementSectionHeading
                  title="Panel"
                  description={`Session-scoped panelists for ${selectedSession.title?.trim() || "this session"}.`}
                />
                <Button
                  type="button"
                  size="compact"
                  variant="outline"
                  disabled={!canOperate || selectedSession.status === "CANCELLED"}
                  onClick={() => setModal({ kind: "panelist" })}
                >
                  Add panelist
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {panelists.length === 0 ? (
                <PlacementEmptyState
                  title="No panelists"
                  description="Add company, internal, or external panelists for this session."
                />
              ) : (
                <PlacementTable minWidth={640}>
                  <thead>
                    <tr className={PLACEMENT_TR_HEAD}>
                      <th className={PLACEMENT_TH}>Name</th>
                      <th className={PLACEMENT_TH}>Designation</th>
                      <th className={PLACEMENT_TH}>Organization</th>
                      <th className={PLACEMENT_TH}>Type</th>
                      <th className={cn(PLACEMENT_TH_LAST, "text-right")}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                      {panelists.map((row) => (
                        <tr key={row.id} className={PLACEMENT_TR_BODY}>
                          <td className={PLACEMENT_TD}>{row.full_name}</td>
                          <td className={PLACEMENT_TD}>{row.designation ?? "—"}</td>
                          <td className={PLACEMENT_TD}>{row.organization ?? "—"}</td>
                          <td className={PLACEMENT_TD}>
                            {PLACEMENT_INTERVIEW_PANELIST_TYPE_LABELS[row.interviewer_type] ??
                              row.interviewer_type}
                          </td>
                          <td className={cn(PLACEMENT_TD_LAST, "text-right")}>
                            {canOperate && selectedSession.status !== "CANCELLED" ? (
                              <form action={panelAction}>
                                <input type="hidden" name="driveId" value={driveId} />
                                <input type="hidden" name="intent" value="delete" />
                                <input type="hidden" name="id" value={row.id} />
                                <Button
                                  type="submit"
                                  size="row"
                                  variant="ghost"
                                  disabled={panelPending}
                                >
                                  Remove
                                </Button>
                              </form>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </PlacementTable>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <PlacementSectionHeading
                  title="Candidate appointments"
                  description="Interview attendance is separate from drive attendance. Recommendation does not change the round decision."
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="compact"
                    disabled={
                      !canOperate ||
                      selectedSession.status !== "SCHEDULED" ||
                      schedulableCandidates.length === 0
                    }
                    onClick={() => setModal({ kind: "schedule" })}
                  >
                    Schedule candidate
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    variant="outline"
                    disabled={!canOperate || selectedSession.status !== "SCHEDULED"}
                    onClick={() => setModal({ kind: "bulk-schedule" })}
                  >
                    Bulk schedule
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {activeAppointments.length === 0 ? (
                <PlacementEmptyState
                  title="No appointments"
                  description="Schedule candidates from this round’s candidate pool."
                  actionHint={
                    selectedSession.status !== "SCHEDULED"
                      ? "Schedule the interview session before assigning candidates."
                      : schedulableCandidates.length === 0
                        ? "No schedulable candidates remain for this stage."
                        : undefined
                  }
                />
              ) : (
                <PlacementTable minWidth={960}>
                  <thead>
                    <tr className={PLACEMENT_TR_HEAD}>
                      <th className={PLACEMENT_TH}>Register</th>
                      <th className={PLACEMENT_TH}>Student</th>
                      <th className={PLACEMENT_TH}>Scheduled</th>
                      <th className={PLACEMENT_TH}>Interview status</th>
                      <th className={PLACEMENT_TH}>Recommendation</th>
                      <th className={PLACEMENT_TH}>Round decision</th>
                      <th className={cn(PLACEMENT_TH_LAST, "text-right")}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                      {activeAppointments.map((row) => {
                        const student = appointmentStudentLabel(row);
                        const decision = decisionsByStudent.get(row.student_id) ?? null;
                        return (
                          <tr key={row.id} className={PLACEMENT_TR_BODY}>
                            <td className={PLACEMENT_TD}>{student.register}</td>
                            <td className={PLACEMENT_TD}>{student.name}</td>
                            <td className={PLACEMENT_TD}>
                              <div>{formatDriveDateTime(row.scheduled_start_at, timeZone)}</div>
                              <div className="text-xs text-[var(--issm-muted)]">
                                to {formatDriveDateTime(row.scheduled_end_at, timeZone)}
                              </div>
                            </td>
                            <td className={PLACEMENT_TD}>
                              <PlacementInterviewAppointmentStatusBadge status={row.status} />
                            </td>
                            <td className={PLACEMENT_TD}>
                              <PlacementInterviewRecommendationBadge
                                recommendation={row.recommendation}
                              />
                            </td>
                            <td className={PLACEMENT_TD}>
                              {decision ? (
                                <PlacementSelectionDecisionBadge decision={decision} />
                              ) : (
                                <span className="text-[var(--issm-muted)]">No decision yet</span>
                              )}
                            </td>
                            <td className={cn(PLACEMENT_TD_LAST, "text-right")}>
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {canOperate && canMarkInterviewAttendance(row.status) ? (
                                  <>
                                    <form action={appointmentAction}>
                                      <input type="hidden" name="driveId" value={driveId} />
                                      <input type="hidden" name="intent" value="mark" />
                                      <input type="hidden" name="appointmentId" value={row.id} />
                                      <input type="hidden" name="status" value="COMPLETED" />
                                      <Button
                                        type="submit"
                                        size="row"
                                        variant="outline"
                                        disabled={appointmentPending}
                                      >
                                        Completed
                                      </Button>
                                    </form>
                                    <form action={appointmentAction}>
                                      <input type="hidden" name="driveId" value={driveId} />
                                      <input type="hidden" name="intent" value="mark" />
                                      <input type="hidden" name="appointmentId" value={row.id} />
                                      <input type="hidden" name="status" value="NO_SHOW" />
                                      <Button
                                        type="submit"
                                        size="row"
                                        variant="outline"
                                        disabled={appointmentPending}
                                      >
                                        No show
                                      </Button>
                                    </form>
                                    <Button
                                      type="button"
                                      size="row"
                                      variant="outline"
                                      onClick={() =>
                                        setModal({ kind: "reschedule", appointment: row })
                                      }
                                    >
                                      Reschedule
                                    </Button>
                                    <Button
                                      type="button"
                                      size="row"
                                      variant="ghost"
                                      onClick={() =>
                                        setModal({ kind: "cancel-appointment", appointment: row })
                                      }
                                    >
                                      Cancel
                                    </Button>
                                  </>
                                ) : null}
                                {canOperate && canCorrectInterviewAttendance(row.status) ? (
                                  <Button
                                    type="button"
                                    size="row"
                                    variant="outline"
                                    onClick={() =>
                                      setModal({ kind: "correct-attendance", appointment: row })
                                    }
                                  >
                                    Correct attendance
                                  </Button>
                                ) : null}
                                {canOperate &&
                                (row.status === "COMPLETED" ||
                                  row.status === "NO_SHOW" ||
                                  row.status === "SCHEDULED") ? (
                                  <Button
                                    type="button"
                                    size="row"
                                    variant="outline"
                                    onClick={() => setModal({ kind: "feedback", appointment: row })}
                                  >
                                    Feedback
                                  </Button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </PlacementTable>
              )}

              {historyAppointments.length > 0 ? (
                <div className="space-y-2">
                  <Button
                    type="button"
                    size="compact"
                    variant="secondary"
                    onClick={() => setShowHistory((value) => !value)}
                  >
                    {showHistory ? "Hide" : "Show"} superseded history (
                    {historyAppointments.length})
                  </Button>
                  {showHistory ? (
                    <PlacementTable minWidth={560}>
                      <thead>
                        <tr className={PLACEMENT_TR_HEAD}>
                          <th className={PLACEMENT_TH}>Register</th>
                          <th className={PLACEMENT_TH}>Was scheduled</th>
                          <th className={PLACEMENT_TH}>Reason</th>
                          <th className={PLACEMENT_TH_LAST}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                          {historyAppointments.map((row) => {
                            const student = appointmentStudentLabel(row);
                            return (
                              <tr key={row.id} className={PLACEMENT_TR_BODY}>
                                <td className={PLACEMENT_TD}>{student.register}</td>
                                <td className={PLACEMENT_TD}>
                                  {formatDriveDateTime(row.scheduled_start_at, timeZone)}
                                </td>
                                <td className={PLACEMENT_TD}>{row.supersede_reason ?? "—"}</td>
                                <td className={PLACEMENT_TD_LAST}>
                                  <PlacementInterviewAppointmentStatusBadge status={row.status} />
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </PlacementTable>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : null}

      {/* Modals */}
      {modal?.kind === "create-session" && selectedStage ? (
        <PlacementModal
          title="Create interview session"
          description="Creates a Draft session under the selected hiring round."
          size="lg"
          onClose={() => setModal(null)}
        >
          <form action={sessionAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="create" />
            <input type="hidden" name="stageId" value={selectedStage.id} />
            {sessionResult && !sessionResult.ok ? (
              <PlacementFeedback ok={false} message={sessionResult.message} />
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Title</span>
                <Input name="title" className="h-9 text-sm" placeholder="Optional display label" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Starts at</span>
                <Input name="startsAt" type="datetime-local" className="h-9 text-sm" required />
                <FieldError result={sessionResult} name="startsAt" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Ends at</span>
                <Input name="endsAt" type="datetime-local" className="h-9 text-sm" required />
                <FieldError result={sessionResult} name="endsAt" />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Mode</span>
                <select
                  name="mode"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={createMode}
                  onChange={(event) => setCreateMode(event.target.value as PlacementInterviewMode)}
                >
                  {PLACEMENT_INTERVIEW_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {PLACEMENT_INTERVIEW_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>
              <ModeFields mode={createMode} />
            </div>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={sessionPending}>
                {sessionPending ? "Saving…" : "Create draft"}
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "edit-session" ? (
        <PlacementModal
          title="Edit draft session"
          size="lg"
          onClose={() => setModal(null)}
        >
          <form action={sessionAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="update" />
            <input type="hidden" name="id" value={modal.session.id} />
            {sessionResult && !sessionResult.ok ? (
              <PlacementFeedback ok={false} message={sessionResult.message} />
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Title</span>
                <Input
                  name="title"
                  className="h-9 text-sm"
                  defaultValue={modal.session.title ?? ""}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Starts at</span>
                <Input
                  name="startsAt"
                  type="datetime-local"
                  className="h-9 text-sm"
                  required
                  defaultValue={
                    timeZone ? toDateTimeLocalValue(modal.session.starts_at, timeZone) : ""
                  }
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Ends at</span>
                <Input
                  name="endsAt"
                  type="datetime-local"
                  className="h-9 text-sm"
                  required
                  defaultValue={
                    timeZone ? toDateTimeLocalValue(modal.session.ends_at, timeZone) : ""
                  }
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Mode</span>
                <select
                  name="mode"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={editMode}
                  onChange={(event) => setEditMode(event.target.value as PlacementInterviewMode)}
                >
                  {PLACEMENT_INTERVIEW_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {PLACEMENT_INTERVIEW_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>
              <ModeFields
                mode={editMode}
                defaults={{
                  venue: modal.session.venue,
                  meetingUrl: modal.session.meeting_url,
                  joiningInstructions: modal.session.joining_instructions,
                }}
              />
            </div>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={sessionPending}>
                {sessionPending ? "Saving…" : "Save draft"}
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "cancel-session" ? (
        <PlacementModal title="Cancel interview session" size="sm" onClose={() => setModal(null)}>
          <form action={sessionAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="transition" />
            <input type="hidden" name="id" value={modal.session.id} />
            <input type="hidden" name="expectedStatus" value={modal.session.status} />
            <input type="hidden" name="nextStatus" value="CANCELLED" />
            <p className="text-sm text-[var(--issm-muted)]">
              Cancelling also cancels active scheduled appointments for this session.
            </p>
            {sessionResult && !sessionResult.ok ? (
              <PlacementFeedback ok={false} message={sessionResult.message} />
            ) : null}
            <label className="block space-y-1">
              <span className="text-xs font-medium">Reason</span>
              <textarea
                name="reason"
                required
                minLength={3}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
              <FieldError result={sessionResult} name="reason" />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Keep session
              </Button>
              <Button type="submit" size="compact" disabled={sessionPending}>
                Cancel session
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "panelist" && selectedSession ? (
        <PlacementModal title="Add panelist" size="md" onClose={() => setModal(null)}>
          <form action={panelAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="upsert" />
            <input type="hidden" name="sessionId" value={selectedSession.id} />
            {panelResult && !panelResult.ok ? (
              <PlacementFeedback ok={false} message={panelResult.message} />
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Full name</span>
                <Input name="fullName" className="h-9 text-sm" required />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Type</span>
                <select
                  name="interviewerType"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  defaultValue="COMPANY"
                >
                  {PLACEMENT_INTERVIEW_PANELIST_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {PLACEMENT_INTERVIEW_PANELIST_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Designation</span>
                <Input name="designation" className="h-9 text-sm" />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Organization</span>
                <Input name="organization" className="h-9 text-sm" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Email</span>
                <Input name="email" type="email" className="h-9 text-sm" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Phone</span>
                <Input name="phone" className="h-9 text-sm" />
              </label>
            </div>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={panelPending}>
                Save panelist
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "schedule" && selectedSession ? (
        <PlacementModal
          title="Schedule candidate"
          description="Only hiring-round candidates with no decision, Pending, or On hold can be scheduled."
          size="md"
          onClose={() => setModal(null)}
        >
          <form action={appointmentAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="schedule" />
            <input type="hidden" name="sessionId" value={selectedSession.id} />
            {appointmentResult && !appointmentResult.ok ? (
              <PlacementFeedback ok={false} message={appointmentResult.message} />
            ) : null}
            {schedulableCandidates.length === 0 ? (
              <PlacementEmptyState
                title="No candidates available"
                description="All stage candidates are already scheduled or blocked by a round decision."
              />
            ) : (
              <label className="block space-y-1">
                <span className="text-xs font-medium">Stage candidate</span>
                <select
                  name="studentId"
                  required
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select candidate
                  </option>
                  {schedulableCandidates.map((candidate) => {
                    const label = studentLabel(candidate);
                    const decision = decisionsByStudent.get(candidate.student_id);
                    return (
                      <option key={candidate.id} value={candidate.student_id}>
                        {label.register} — {label.name}
                        {decision
                          ? ` (${PLACEMENT_SELECTION_DECISION_LABELS[decision]})`
                          : " (No decision)"}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}
            <p className="text-xs text-[var(--issm-muted)]">
              Appointment time defaults to the session window unless overridden later via
              reschedule.
            </p>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                disabled={appointmentPending || schedulableCandidates.length === 0}
              >
                Schedule
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "bulk-schedule" && selectedSession ? (
        <PlacementModal
          title="Bulk schedule candidates"
          description="Schedules all remaining eligible hiring-round candidates into this session window."
          size="sm"
          onClose={() => setModal(null)}
        >
          <form action={appointmentAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="bulk" />
            <input type="hidden" name="sessionId" value={selectedSession.id} />
            {appointmentResult && !appointmentResult.ok ? (
              <PlacementFeedback ok={false} message={appointmentResult.message} />
            ) : null}
            <p className="text-sm text-[var(--issm-muted)]">
              Eligible now: {schedulableCandidates.length} candidate
              {schedulableCandidates.length === 1 ? "" : "s"}.
            </p>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={appointmentPending}>
                Run bulk schedule
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "reschedule" && selectedSession ? (
        <PlacementModal
          title="Reschedule appointment"
          description="Creates a new SCHEDULED row and marks the previous appointment SUPERSEDED."
          size="md"
          onClose={() => setModal(null)}
        >
          <form action={appointmentAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="reschedule" />
            <input type="hidden" name="appointmentId" value={modal.appointment.id} />
            <input type="hidden" name="sessionId" value={selectedSession.id} />
            {appointmentResult && !appointmentResult.ok ? (
              <PlacementFeedback ok={false} message={appointmentResult.message} />
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium">New start</span>
                <Input
                  name="scheduledStartAt"
                  type="datetime-local"
                  className="h-9 text-sm"
                  defaultValue={
                    timeZone
                      ? toDateTimeLocalValue(modal.appointment.scheduled_start_at, timeZone)
                      : ""
                  }
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">New end</span>
                <Input
                  name="scheduledEndAt"
                  type="datetime-local"
                  className="h-9 text-sm"
                  defaultValue={
                    timeZone
                      ? toDateTimeLocalValue(modal.appointment.scheduled_end_at, timeZone)
                      : ""
                  }
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Reason</span>
                <textarea
                  name="reason"
                  required
                  minLength={3}
                  rows={3}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
                <FieldError result={appointmentResult} name="reason" />
              </label>
            </div>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={appointmentPending}>
                Reschedule
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "cancel-appointment" ? (
        <PlacementModal title="Cancel appointment" size="sm" onClose={() => setModal(null)}>
          <form action={appointmentAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="cancel" />
            <input type="hidden" name="appointmentId" value={modal.appointment.id} />
            {appointmentResult && !appointmentResult.ok ? (
              <PlacementFeedback ok={false} message={appointmentResult.message} />
            ) : null}
            <label className="block space-y-1">
              <span className="text-xs font-medium">Reason</span>
              <textarea
                name="reason"
                required
                minLength={3}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Keep appointment
              </Button>
              <Button type="submit" size="compact" disabled={appointmentPending}>
                Cancel appointment
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "correct-attendance" ? (
        <PlacementModal
          title="Correct interview attendance"
          description="This updates interview attendance only. Drive attendance is not changed."
          size="sm"
          onClose={() => setModal(null)}
        >
          <form action={appointmentAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="correct" />
            <input type="hidden" name="appointmentId" value={modal.appointment.id} />
            {appointmentResult && !appointmentResult.ok ? (
              <PlacementFeedback ok={false} message={appointmentResult.message} />
            ) : null}
            <label className="block space-y-1">
              <span className="text-xs font-medium">Corrected status</span>
              <select
                name="status"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                defaultValue={
                  modal.appointment.status === "NO_SHOW" ? "COMPLETED" : "NO_SHOW"
                }
              >
                <option value="COMPLETED">Completed</option>
                <option value="NO_SHOW">No show</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Reason</span>
              <textarea
                name="reason"
                required
                minLength={3}
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={appointmentPending}>
                Save correction
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}

      {modal?.kind === "feedback" ? (
        <PlacementModal
          title="Interview feedback"
          description="Panel-consolidated feedback. Recommendation is advisory and does not write the round decision."
          size="lg"
          onClose={() => setModal(null)}
        >
          <form action={appointmentAction} className="space-y-4 px-5 pb-5">
            <input type="hidden" name="driveId" value={driveId} />
            <input type="hidden" name="intent" value="feedback" />
            <input type="hidden" name="appointmentId" value={modal.appointment.id} />
            {appointmentResult && !appointmentResult.ok ? (
              <PlacementFeedback ok={false} message={appointmentResult.message} />
            ) : null}
            <div className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-xs text-[var(--issm-muted)]">
              Interview recommendation ≠ selection decision. Manage the official decision in
              Hiring rounds.
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  ["overallRating", "Overall", modal.appointment.overall_rating],
                  ["technicalRating", "Technical", modal.appointment.technical_rating],
                  ["communicationRating", "Communication", modal.appointment.communication_rating],
                  [
                    "problemSolvingRating",
                    "Problem solving",
                    modal.appointment.problem_solving_rating,
                  ],
                  ["domainRating", "Domain", modal.appointment.domain_rating],
                ] as const
              ).map(([name, label, value]) => (
                <label key={name} className="block space-y-1">
                  <span className="text-xs font-medium">{label} (1–5, optional)</span>
                  <Input
                    name={name}
                    type="number"
                    min={1}
                    max={5}
                    className="h-9 text-sm"
                    defaultValue={value ?? ""}
                  />
                </label>
              ))}
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Recommendation</span>
                <select
                  name="recommendation"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  defaultValue={modal.appointment.recommendation}
                >
                  {PLACEMENT_INTERVIEW_RECOMMENDATIONS.map((value) => (
                    <option key={value} value={value}>
                      {PLACEMENT_INTERVIEW_RECOMMENDATION_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Strengths</span>
                <textarea
                  name="strengths"
                  rows={2}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  defaultValue={modal.appointment.strengths ?? ""}
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Concerns</span>
                <textarea
                  name="concerns"
                  rows={2}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  defaultValue={modal.appointment.concerns ?? ""}
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Comments</span>
                <textarea
                  name="comments"
                  rows={3}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  defaultValue={modal.appointment.comments ?? ""}
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">
                  Correction reason (required when updating existing feedback)
                </span>
                <Input name="reason" className="h-9 text-sm" />
                <FieldError result={appointmentResult} name="reason" />
              </label>
            </div>
            <PlacementModalFooter>
              <Button type="button" variant="secondary" size="compact" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="compact" disabled={appointmentPending}>
                Save feedback
              </Button>
            </PlacementModalFooter>
          </form>
        </PlacementModal>
      ) : null}
    </div>
  );
}
