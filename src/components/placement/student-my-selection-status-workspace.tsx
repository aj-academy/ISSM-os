"use client";

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import {
  PlacementFinalSelectionResultBadge,
  PlacementInterviewAppointmentStatusBadge,
  PlacementSelectionDecisionBadge,
  PlacementSelectionStatusBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import { placementReadableLabel } from "@/lib/placement/display-label";
import {
  StudentEmptyCopy,
  StudentJourneyNav,
  StudentMetaList,
  StudentPaletteScope,
  StudentSurface,
  formatStudentDateTime,
} from "@/components/placement/student-journey";
import { Button } from "@/components/ui/button";
import {
  PLACEMENT_INTERVIEW_MODE_LABELS,
  PLACEMENT_SELECTION_STAGE_TYPE_LABELS,
  selectionDecisionLabelForStage,
  type PlacementSelectionStageType,
  type PlacementStudentFinalSelectionItem,
  type PlacementStudentInterviewScheduleItem,
  type PlacementStudentSelectionItem,
} from "@/types/placement";

/** Stages that commonly host P8 interview sessions — empty copy only for these. */
const INTERVIEW_CAPABLE_STAGE_TYPES = new Set<PlacementSelectionStageType>([
  "TECHNICAL_ROUND",
  "HR_ROUND",
  "MANAGERIAL_ROUND",
  "CASE_DISCUSSION",
  "PRESENTATION",
  "OTHER",
]);

type DriveGroup = {
  driveId: string;
  driveCode: string;
  driveTitle: string;
  companyName: string;
  stages: PlacementStudentSelectionItem[];
};

function groupByDrive(rows: PlacementStudentSelectionItem[]): DriveGroup[] {
  const groups: DriveGroup[] = [];
  const indexByDrive = new Map<string, number>();
  for (const row of rows) {
    const existing = indexByDrive.get(row.drive_id);
    if (existing == null) {
      indexByDrive.set(row.drive_id, groups.length);
      groups.push({
        driveId: row.drive_id,
        driveCode: row.drive_code,
        driveTitle: row.drive_title,
        companyName: row.company_name,
        stages: [row],
      });
    } else {
      groups[existing].stages.push(row);
    }
  }
  for (const group of groups) {
    group.stages.sort((a, b) => a.sequence_no - b.sequence_no);
  }
  return groups;
}

/** Attach published P9 rows to drive groups; add drive surfaces when P9 exists without P7 rows. */
function mergeFinalSelectionDrives(
  groups: DriveGroup[],
  finals: PlacementStudentFinalSelectionItem[],
): DriveGroup[] {
  const indexByDrive = new Map(groups.map((group, index) => [group.driveId, index]));
  const next = groups.map((group) => ({ ...group, stages: [...group.stages] }));
  for (const item of finals) {
    if (indexByDrive.has(item.drive_id)) continue;
    indexByDrive.set(item.drive_id, next.length);
    next.push({
      driveId: item.drive_id,
      driveCode: "",
      driveTitle: item.drive_title,
      companyName: item.company_name,
      stages: [],
    });
  }
  return next;
}

function groupFinalSelectionsByDrive(items: PlacementStudentFinalSelectionItem[]) {
  const map = new Map<string, PlacementStudentFinalSelectionItem[]>();
  for (const item of items) {
    const list = map.get(item.drive_id) ?? [];
    list.push(item);
    map.set(item.drive_id, list);
  }
  return map;
}

function formatStudentDate(value: string | null | undefined) {
  if (!value) return null;
  const dateOnly = value.slice(0, 10);
  const parts = dateOnly.split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return null;
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function groupInterviewsByStage(interviews: PlacementStudentInterviewScheduleItem[]) {
  const map = new Map<string, PlacementStudentInterviewScheduleItem[]>();
  for (const item of interviews) {
    // Student-safe RPC already omits SUPERSEDED; keep the guard for UI clarity.
    if (item.status === "SUPERSEDED") continue;
    const list = map.get(item.stage_id) ?? [];
    list.push(item);
    map.set(item.stage_id, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.scheduled_start_at.localeCompare(b.scheduled_start_at));
  }
  return map;
}

function partitionStageInterviews(items: PlacementStudentInterviewScheduleItem[]) {
  const current = items.filter((item) => item.status === "SCHEDULED");
  const historical = items.filter((item) => item.status !== "SCHEDULED");
  return { current, historical };
}

function isSafeHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function StudentInterviewDetails({ item }: { item: PlacementStudentInterviewScheduleItem }) {
  const modeLabel = PLACEMENT_INTERVIEW_MODE_LABELS[item.mode] ?? item.mode;
  const meta: Array<{ label: string; value: ReactNode }> = [
    { label: "When", value: formatStudentDateTime(item.scheduled_start_at) },
    { label: "Ends", value: formatStudentDateTime(item.scheduled_end_at) },
    { label: "Mode", value: modeLabel },
  ];

  if (item.mode === "IN_PERSON" && item.venue?.trim()) {
    meta.push({ label: "Venue", value: item.venue.trim() });
  }
  if (item.mode === "ONLINE" && item.meeting_url?.trim()) {
    meta.push({
      label: "Meeting link",
      value: <span className="break-all">{item.meeting_url.trim()}</span>,
    });
  }
  if (
    (item.mode === "ONLINE" || item.mode === "PHONE") &&
    item.joining_instructions?.trim()
  ) {
    meta.push({
      label: item.mode === "PHONE" ? "Call instructions" : "Joining instructions",
      value: item.joining_instructions.trim(),
    });
  }
  if (item.session_title?.trim()) {
    meta.push({ label: "Session", value: item.session_title.trim() });
  }

  const joinUrl =
    item.mode === "ONLINE" && item.meeting_url?.trim() && isSafeHttpUrl(item.meeting_url.trim())
      ? item.meeting_url.trim()
      : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold text-[var(--issm-muted)]">
          Interview
        </p>
        <PlacementInterviewAppointmentStatusBadge status={item.status} />
      </div>
      <StudentMetaList items={meta} />
      {joinUrl && item.status === "SCHEDULED" ? (
        <Button asChild size="sm" className="w-full sm:w-auto">
          <a href={joinUrl} target="_blank" rel="noopener noreferrer">
            Join Interview
          </a>
        </Button>
      ) : null}
      {item.status === "NO_SHOW" ? (
        <p className="text-xs text-[var(--issm-muted)]">
          This records interview attendance only. Your official selection outcome still follows
          published stage results.
        </p>
      ) : null}
    </div>
  );
}

function StageInterviewSection({
  stageType,
  items,
}: {
  stageType: PlacementSelectionStageType;
  items: PlacementStudentInterviewScheduleItem[];
}) {
  const capable = INTERVIEW_CAPABLE_STAGE_TYPES.has(stageType);
  if (items.length === 0 && !capable) return null;

  if (items.length === 0) {
    return (
      <div className="mt-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2.5">
        <p className="text-xs font-semibold text-[var(--issm-muted)]">
          Interview
        </p>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          No interview has been scheduled for this stage.
        </p>
      </div>
    );
  }

  const { current, historical } = partitionStageInterviews(items);
  const primary = current[0] ?? historical[0] ?? null;
  const secondaryCurrent = current.slice(1);
  const secondaryHistorical = primary && primary.status === "SCHEDULED" ? historical : historical.slice(1);

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-3">
      {primary ? <StudentInterviewDetails item={primary} /> : null}
      {secondaryCurrent.map((item) => (
        <div key={item.id} className="border-t border-[var(--issm-line)] pt-3">
          <StudentInterviewDetails item={item} />
        </div>
      ))}
      {secondaryHistorical.length > 0 ? (
        <details className="group border-t border-[var(--issm-line)] pt-3">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-[var(--issm-muted)] [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
            Earlier interview updates ({secondaryHistorical.length})
          </summary>
          <div className="mt-3 space-y-3">
            {secondaryHistorical.map((item) => (
              <div
                key={item.id}
                className="rounded-md border border-dashed border-[var(--issm-line)] bg-white/60 px-3 py-2"
              >
                <StudentInterviewDetails item={item} />
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function StudentFinalSelectionDetails({ item }: { item: PlacementStudentFinalSelectionItem }) {
  const selectionDate = formatStudentDate(item.selection_date);
  const meta: Array<{ label: string; value: ReactNode }> = [
    { label: "Company", value: item.company_name || "—" },
    { label: "Role", value: item.role || "—" },
    { label: "Location", value: item.location || "—" },
  ];
  if (selectionDate) {
    meta.push({ label: "Selection date", value: selectionDate });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold text-[var(--issm-muted)]">Final Result</p>
        <PlacementFinalSelectionResultBadge status={item.status} />
      </div>
      <StudentMetaList items={meta} />
      {item.status === "WAITLISTED" ? (
        <p className="text-xs text-[var(--issm-muted)]">
          You are currently on the company&apos;s final waitlist.
        </p>
      ) : null}
    </div>
  );
}

function DriveFinalSelectionSection({
  items,
}: {
  items: PlacementStudentFinalSelectionItem[];
}) {
  if (items.length === 0) return null;

  return (
    <div className="space-y-3 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-3">
      {items.map((item, index) => (
        <div
          key={item.id}
          className={index === 0 ? undefined : "border-t border-[var(--issm-line)] pt-3"}
        >
          <StudentFinalSelectionDetails item={item} />
        </div>
      ))}
    </div>
  );
}

export function StudentMySelectionStatusWorkspace({
  history = [],
  rows,
  interviews = [],
  finalSelections = [],
  configured,
  loadError,
  historyLoadError,
  interviewLoadError,
  finalSelectionLoadError,
}: {
  history?: Array<{
    drive_id: string;
    company_name: string;
    job_role: string;
    job_location: string;
    drive_start_at: string | null;
    registration_status: string;
  }>;
  rows: PlacementStudentSelectionItem[];
  interviews?: PlacementStudentInterviewScheduleItem[];
  finalSelections?: PlacementStudentFinalSelectionItem[];
  configured: boolean;
  loadError?: string;
  historyLoadError?: string;
  interviewLoadError?: string;
  finalSelectionLoadError?: string;
}) {
  const groups = mergeFinalSelectionDrives(groupByDrive(rows), finalSelections);
  const interviewsByStage = groupInterviewsByStage(interviews);
  const finalsByDrive = groupFinalSelectionsByDrive(finalSelections);
  const hasVisibleContent = groups.length > 0;
  const historyCards = history.filter(
    (card) => !groups.some((group) => group.driveId === card.drive_id),
  );

  return (
    <StudentPaletteScope className="space-y-4">
      <div className="space-y-3">
        <StudentJourneyNav current="my-selection-status" />
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--student-navy)]">
            My Placement Journey
          </h1>
          <p className="mt-0.5 text-sm text-[var(--student-muted)]">
            Track participation, stages, final result, and offers
          </p>
        </div>
      </div>
      {historyCards.length > 0 ? (
        <div className="space-y-3">
          {historyCards.map((card) => (
            <StudentSurface key={card.drive_id}>
              <h2 className="text-sm font-semibold text-[var(--student-navy)]">
                {card.company_name} — {card.job_role}
              </h2>
              <StudentMetaList
                items={[
                  {
                    label: "Drive date",
                    value: card.drive_start_at ? formatStudentDateTime(card.drive_start_at) : "Not scheduled",
                  },
                  { label: "Location", value: card.job_location },
                  {
                    label: "Participation",
                    value: card.registration_status === "NOT_INTERESTED" ? "Not Interested" : "Applied",
                  },
                ]}
              />
            </StudentSurface>
          ))}
        </div>
      ) : null}

      {!configured ? (
        <StudentEmptyCopy
          title="Database is not configured"
          description="Connect Supabase before students can view published selection status."
        />
      ) : null}

      {configured && historyLoadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">
            Unable to load placement history
          </h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]" role="alert">
            {historyLoadError}
          </p>
        </StudentSurface>
      ) : null}

      {configured && loadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">
            Unable to load selection status
          </h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">{loadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && interviewLoadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">
            Unable to load interview schedule
          </h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">{interviewLoadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && finalSelectionLoadError ? (
        <StudentSurface>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">
            Unable to load final selection
          </h2>
          <p className="mt-1 text-sm text-[var(--issm-danger)]">{finalSelectionLoadError}</p>
        </StudentSurface>
      ) : null}

      {configured && !loadError && !hasVisibleContent ? (
        <StudentEmptyCopy
          title="No journey updates yet"
          description="Progress appears here after you apply and stages are published."
        />
      ) : null}

      {groups.map((group) => {
        const driveFinals = finalsByDrive.get(group.driveId) ?? [];
        return (
          <StudentSurface key={group.driveId} className="space-y-4">
            <div>
              {group.companyName ? (
                <p className="text-xs font-medium text-[var(--issm-muted)]">
                  {placementReadableLabel(group.companyName)}
                </p>
              ) : null}
              <h2 className="mt-1 text-base font-semibold text-[var(--issm-navy)]">
                {placementReadableLabel(group.driveTitle) || "Placement drive"}
              </h2>
            </div>

            {group.stages.length > 0 ? (
              <ol className="space-y-0">
                {group.stages.map((row, index) => {
                  const published = row.status === "RESULTS_PUBLISHED" || row.status === "CLOSED";
                  const decisionLabel = published
                    ? row.decision
                      ? selectionDecisionLabelForStage(row.stage_type, row.decision)
                      : "Pending"
                    : "Pending";
                  const last = index === group.stages.length - 1;
                  const stageInterviews = interviewsByStage.get(row.stage_id) ?? [];
                  return (
                    <li key={row.stage_id} className="flex gap-3">
                      <div className="flex w-4 shrink-0 flex-col items-center">
                        <span className="mt-1.5 h-2.5 w-2.5 rounded-full border border-[var(--issm-brand)] bg-[var(--issm-brand)]/20" />
                        {last ? null : (
                          <span className="w-px flex-1 bg-[var(--issm-line)]" aria-hidden />
                        )}
                      </div>
                      <div className={`min-w-0 flex-1 ${last ? "pb-0" : "pb-5"}`}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--issm-navy)]">
                              {row.display_name}
                            </p>
                            <p className="text-xs text-[var(--issm-muted)]">
                              {PLACEMENT_SELECTION_STAGE_TYPE_LABELS[row.stage_type] ??
                                row.stage_type}
                              {row.scheduled_at
                                ? ` · ${formatStudentDateTime(row.scheduled_at)}`
                                : ""}
                              {row.venue ? ` · ${row.venue}` : ""}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <PlacementSelectionStatusBadge status={row.status} />
                            {published && row.decision ? (
                              <PlacementSelectionDecisionBadge
                                decision={row.decision}
                                label={decisionLabel}
                              />
                            ) : (
                              <PlacementStatusBadge label="Pending" tone="info" />
                            )}
                          </div>
                        </div>
                        {row.stage_type === "GROUP_DISCUSSION" && row.gd_group_code ? (
                          <p className="mt-2 text-sm text-[var(--issm-navy)]">
                            GD group {row.gd_group_code}
                          </p>
                        ) : null}
                        <StageInterviewSection
                          stageType={row.stage_type}
                          items={stageInterviews}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : null}

            <DriveFinalSelectionSection items={driveFinals} />
          </StudentSurface>
        );
      })}
    </StudentPaletteScope>
  );
}

