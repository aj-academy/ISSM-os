"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PlacementStudentFilters } from "@/components/placement/placement-student-filters";
import { DriveAttendanceMark } from "@/components/placement/drive-attendance-mark";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementPageHeader,
  PlacementStaffSurface,
  PlacementSummaryStats,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import { PlacementModal, PlacementModalFooter } from "@/components/placement/placement-modal";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { PlacementStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
  PlacementTable,
  PlacementTablePagination,
} from "@/components/placement/placement-table";
import {
  CheckCircle2,
  Plus,
  Search,
  UserCheck,
  Users,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DRIVE_STUDENT_FILTER_LABELS,
  DRIVE_STUDENT_FILTERS,
  driveRosterSource,
  driveRosterStatus,
  studentNextAction,
  type DriveStudentFilter,
  type StudentRoundContext,
} from "@/lib/placement/drive-student-journey";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import {
  PLACEMENT_CAMPUSES,
  PLACEMENT_SPECIALIZATIONS,
  PLACEMENT_YEARS,
  emptyQualificationFilter,
  matchesQualificationFilter,
  placementCampusLabel,
  placementDisplayValue,
  qualificationFilterIsActive,
  type ConsolidatedStudent,
  type PlacementCampus,
  type PlacementSpecialization,
  type PlacementYear,
  type QualificationFilter,
} from "@/lib/placement/student-dataset";
import { addPlacementDriveParticipantAction } from "@/server/actions/placement";
import type { PlacementDriveStatus } from "@/types/placement";

function studentsHref(
  driveId: string,
  basePath: string,
  input: { filter: DriveStudentFilter; q: string; page: number },
) {
  const params = new URLSearchParams();
  if (input.filter !== "ALL") params.set("studentsFilter", input.filter);
  if (input.q) params.set("studentsQ", input.q);
  if (input.page > 1) params.set("studentsPage", String(input.page));
  const query = params.toString();
  return `${basePath}/${driveId}/registrations${query ? `?${query}` : ""}`;
}

function rosterApplicationSource(input: {
  applicationMethod: string;
  registration: PlacementStudentJourneyRow["registration"];
  baseSource: string;
  formOpened: boolean;
}) {
  if (input.registration !== "REGISTERED") return input.baseSource;
  if (input.applicationMethod === "COMPANY_FORM") {
    return input.formOpened ? "Company Form · Form Opened" : "Company Form";
  }
  if (input.applicationMethod === "ISSM") {
    return input.baseSource === "Open Application" || !input.baseSource
      ? "ISSM Application"
      : `${input.baseSource} · ISSM`;
  }
  return input.baseSource;
}

function statusTone(status: string): "neutral" | "info" | "success" | "warning" {
  if (status === "Participating" || status === "Present" || status === "Selected") return "success";
  if (status === "Candidate") return "info";
  if (status === "Absent") return "warning";
  return "neutral";
}

export function DriveStudentsPanel({
  driveId,
  driveStatus,
  rows,
  attendanceRows = [],
  rounds,
  programmes = {},
  total,
  page,
  pageCount,
  filter,
  search,
  metrics,
  eligibleIds = [],
  manualIds = [],
  applicationMethod = "ISSM",
  companyFormOpenedStudentIds = [],
  loadError,
  dataset = [],
  basePath = PLACEMENTS_DRIVES,
}: {
  driveId: string;
  driveStatus: PlacementDriveStatus | string;
  rows: PlacementStudentJourneyRow[];
  attendanceRows?: PlacementStudentJourneyRow[];
  rounds: StudentRoundContext[];
  programmes?: Record<string, string>;
  total: number;
  page: number;
  pageCount: number;
  applicationMethod?: string;
  companyFormOpenedStudentIds?: string[];
  filter: DriveStudentFilter;
  search: string;
  metrics?: { candidates: number; participating: number; present: number; selected: number };
  eligibleIds?: string[];
  manualIds?: string[];
  loadError?: string;
  dataset?: ConsolidatedStudent[];
  basePath?: string;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [selection, setSelection] = useState<{ driveId: string; ids: string[] }>({
    driveId,
    ids: [],
  });
  const picked = useMemo(
    () => (selection.driveId === driveId ? selection.ids : []),
    [driveId, selection],
  );
  const setPicked = (updater: string[] | ((current: string[]) => string[])) => {
    setSelection((current) => {
      const currentIds = current.driveId === driveId ? current.ids : [];
      const nextIds = typeof updater === "function" ? updater(currentIds) : updater;
      return { driveId, ids: nextIds };
    });
  };
  const [addPicked, setAddPicked] = useState<string[]>([]);
  const [addFilter, setAddFilter] = useState<QualificationFilter>(emptyQualificationFilter());
  const [addQuery, setAddQuery] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [rosterCampus, setRosterCampus] = useState("");
  const [rosterSpec, setRosterSpec] = useState("");
  const [actionNotice, setActionNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const roundByStudent = new Map(rounds.map((round) => [round.studentId, round]));
  const eligible = useMemo(() => new Set(eligibleIds), [eligibleIds]);
  const manual = useMemo(() => new Set(manualIds), [manualIds]);
  const formOpened = useMemo(() => new Set(companyFormOpenedStudentIds), [companyFormOpenedStudentIds]);
  const datasetById = useMemo(() => new Map(dataset.map((student) => [student.studentId, student])), [dataset]);
  const onRosterIds = useMemo(() => new Set(rows.map((row) => row.student_id)), [rows]);
  const canAdd = driveStatus === "OPEN";
  const canMarkParticipating = driveStatus === "OPEN";
  const canMarkAttendance = driveStatus === "IN_PROGRESS";

  const visibleRows = useMemo(() => {
    return rows.filter((row) => {
      const profile = datasetById.get(row.student_id);
      if (rosterCampus === "NOT_SET") {
        if (profile?.campus) return false;
      } else if (rosterCampus && profile?.campus !== rosterCampus) {
        return false;
      }
      if (rosterSpec && (profile?.specialization || programmes[row.student_id]) !== rosterSpec) {
        return false;
      }
      return true;
    });
  }, [datasetById, programmes, rosterCampus, rosterSpec, rows]);

  const candidateIds = useMemo(
    () =>
      visibleRows
        .filter((row) => driveRosterStatus(row) === "Candidate")
        .map((row) => row.student_id),
    [visibleRows],
  );
  const selectedEligibleCount = useMemo(
    () => picked.filter((id) => candidateIds.includes(id)).length,
    [candidateIds, picked],
  );
  const allEligibleSelected =
    candidateIds.length > 0 && candidateIds.every((id) => picked.includes(id));
  const someEligibleSelected = selectedEligibleCount > 0 && !allEligibleSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someEligibleSelected;
    }
  }, [someEligibleSelected]);

  const addHits = useMemo(() => {
    const filterWithName = { ...addFilter, name: addQuery };
    return dataset.filter(
      (student) =>
        !onRosterIds.has(student.studentId) && matchesQualificationFilter(student, filterWithName),
    );
  }, [addFilter, addQuery, dataset, onRosterIds]);

  function toggleSelectAll(checked: boolean) {
    setPicked((current) => {
      if (!checked) {
        return current.filter((id) => !candidateIds.includes(id));
      }
      return [...new Set([...current, ...candidateIds])];
    });
  }

  async function markParticipating(studentIds: string[]) {
    const targets = [...new Set(studentIds.filter(Boolean))];
    if (targets.length === 0 || actionPending) return;
    if (!canMarkParticipating) {
      setActionNotice({
        ok: false,
        message: "Schedule and open the drive first.",
      });
      return;
    }
    setActionPending(true);
    setActionNotice(null);
    const body = new FormData();
    body.set("driveId", driveId);
    for (const studentId of targets) body.append("studentId", studentId);
    const result = await addPlacementDriveParticipantAction(body);
    setActionPending(false);
    setActionNotice({ ok: result.ok, message: result.message });
    const saved = Number(result.saved ?? (result.ok ? targets.length : 0));
    const failedIds = (result.failedIds ?? (result.ok ? [] : targets)).map(String);
    // Always refresh: successes update Participating; eligibility failures clear stale Candidates.
    setPicked((current) => current.filter((id) => failedIds.includes(id)));
    setAddPicked((current) => current.filter((id) => failedIds.includes(id)));
    if (failedIds.length === 0) setAdding(false);
    if (saved > 0 || result.ok || failedIds.length > 0) {
      router.refresh();
    }
  }

  const hrefFor = (next: Partial<{ filter: DriveStudentFilter; q: string; page: number }>) =>
    studentsHref(driveId, basePath, {
      filter: next.filter ?? filter,
      q: next.q ?? search,
      page: next.page ?? 1,
    });

  return (
    <section className="space-y-4">
      <PlacementPageHeader
        title="Students"
        description={metrics ? `${metrics.participating} participating` : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            {canMarkParticipating && candidateIds.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                disabled={actionPending || selectedEligibleCount === 0}
                onClick={() =>
                  markParticipating(picked.filter((id) => candidateIds.includes(id)))
                }
              >
                {selectedEligibleCount > 0
                  ? `Mark Participating (${selectedEligibleCount})`
                  : "Mark Participating"}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={!canMarkAttendance}
              onClick={() => setAttendanceOpen(true)}
            >
              Mark Attendance
            </Button>
            {canAdd ? (
              <Button
                type="button"
                onClick={() => {
                  setAdding(true);
                  setAddPicked([]);
                  setAddFilter(emptyQualificationFilter());
                  setAddQuery("");
                  setShowAdvanced(false);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden />
                Add Students
              </Button>
            ) : null}
          </div>
        }
      />

      {metrics ? (
        <PlacementSummaryStats
          items={[
            { label: "Candidates", value: metrics.candidates, icon: Users },
            { label: "Participating", value: metrics.participating, icon: UserRound },
            { label: "Present", value: metrics.present, icon: CheckCircle2 },
            { label: "Final Cleared", value: metrics.selected, icon: UserCheck },
          ]}
        />
      ) : null}

      {actionNotice ? <PlacementFeedback ok={actionNotice.ok} message={actionNotice.message} /> : null}

      <PlacementStaffSurface className="space-y-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            router.push(
              hrefFor({
                page: 1,
                q: String(form.get("studentsQ") ?? ""),
                filter: String(form.get("studentsFilter") ?? "ALL") as DriveStudentFilter,
              }),
            );
          }}
        >
          <PlacementToolbar className="lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(7rem,1fr)_minmax(8rem,1.2fr)_minmax(9rem,1.2fr)_auto] lg:items-end">
            <label className="relative min-w-0 block">
              <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">Search</span>
              <Search
                className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-[var(--issm-muted)]"
                aria-hidden
              />
              <input
                name="studentsQ"
                defaultValue={search}
                placeholder="Search students..."
                className="h-10 w-full rounded-[10px] border border-[#E5E7EB] bg-white pl-9 pr-3 text-sm"
              />
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">Campus</span>
              <select
                className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
                value={rosterCampus}
                onChange={(event) => setRosterCampus(event.target.value)}
              >
                <option value="">All</option>
                {PLACEMENT_CAMPUSES.map((campus) => (
                  <option key={campus} value={campus}>
                    {campus}
                  </option>
                ))}
                <option value="NOT_SET">Not Set</option>
              </select>
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">
                Specialization
              </span>
              <select
                className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
                value={rosterSpec}
                onChange={(event) => setRosterSpec(event.target.value)}
              >
                <option value="">All</option>
                {PLACEMENT_SPECIALIZATIONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">
                Participation
              </span>
              <select
                name="studentsFilter"
                defaultValue={filter}
                className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
              >
                {DRIVE_STUDENT_FILTERS.map((item) => (
                  <option key={item} value={item}>
                    {DRIVE_STUDENT_FILTER_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="secondary" className="h-10 rounded-[10px]">
              Apply
            </Button>
          </PlacementToolbar>
        </form>

        {loadError ? (
          <PlacementEmptyState icon={Users} title="Unable to load students" description={loadError} />
        ) : null}

        {!loadError && visibleRows.length === 0 ? (
          <PlacementEmptyState
            icon={Users}
            title="No students added to this drive yet."
            description="Add students or wait for candidates to appear in the roster."
            action={
              canAdd ? (
                <Button size="sm" onClick={() => setAdding(true)}>
                  <Plus className="h-4 w-4" aria-hidden />
                  Add Students
                </Button>
              ) : null
            }
          />
        ) : null}

        {visibleRows.length > 0 ? (
          <>
            <div className="hidden lg:block">
              <PlacementTable minWidth={880}>
                <thead>
                  <tr className={PLACEMENT_TR_HEAD}>
                    <th className={PLACEMENT_TH}>
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allEligibleSelected}
                        disabled={candidateIds.length === 0 || actionPending || !canMarkParticipating}
                        aria-label="Select all eligible candidates on this page"
                        className="h-4 w-4"
                        onChange={(event) => toggleSelectAll(event.target.checked)}
                      />
                    </th>
                    <th className={PLACEMENT_TH}>Student</th>
                    <th className={PLACEMENT_TH}>Campus</th>
                    <th className={PLACEMENT_TH}>Year</th>
                    <th className={PLACEMENT_TH}>Specialization</th>
                    <th className={PLACEMENT_TH}>Participation</th>
                    <th className={PLACEMENT_TH}>Attendance</th>
                    <th className={PLACEMENT_TH}>Final Result</th>
                    <th className={`${PLACEMENT_TH} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const round = roundByStudent.get(row.student_id) ?? null;
                    const action = studentNextAction(row, { driveId, driveStatus, round, basePath });
                    const status = driveRosterStatus(row);
                    const baseSource =
                      driveRosterSource(
                        row.student_id,
                        { eligibleIds: eligible, manualIds: manual },
                        row.registration,
                      ) ?? "";
                    const source = rosterApplicationSource({
                      applicationMethod,
                      registration: row.registration,
                      baseSource,
                      formOpened: formOpened.has(row.student_id),
                    });
                    const profile = datasetById.get(row.student_id);
                    const candidate = status === "Candidate";
                    return (
                      <tr key={row.student_id} className={PLACEMENT_TR_BODY}>
                        <td className={PLACEMENT_TD}>
                          {candidate ? (
                            <input
                              type="checkbox"
                              checked={picked.includes(row.student_id)}
                              disabled={!canMarkParticipating || actionPending}
                              aria-label={`Select ${row.full_name || "student"}`}
                              className="h-4 w-4"
                              onChange={(event) => {
                                setPicked((current) =>
                                  event.target.checked
                                    ? [...current, row.student_id]
                                    : current.filter((id) => id !== row.student_id),
                                );
                              }}
                            />
                          ) : null}
                        </td>
                        <td className={PLACEMENT_TD}>
                          <p className="font-semibold text-[#102A43]">
                            {row.full_name.trim() || "Name unavailable"}
                          </p>
                          <p className="text-xs text-[var(--issm-muted)]">
                            {row.register_number || "—"}
                          </p>
                        </td>
                        <td className={PLACEMENT_TD}>
                          {profile?.campus ? placementCampusLabel(profile.campus as PlacementCampus) : "—"}
                        </td>
                        <td className={PLACEMENT_TD}>
                          {placementDisplayValue(profile?.year ?? null)}
                        </td>
                        <td className={PLACEMENT_TD}>
                          {profile?.specialization || programmes[row.student_id] || "—"}
                        </td>
                        <td className={PLACEMENT_TD}>
                          <PlacementStatusBadge label={status} tone={statusTone(status)} />
                          {source ? (
                            <p className="mt-1 text-[11px] text-[var(--issm-muted)]">{source}</p>
                          ) : null}
                        </td>
                        <td className={PLACEMENT_TD}>
                          {row.attendance === "PRESENT" || row.attendance === "ABSENT" ? (
                            <PlacementStatusBadge
                              label={row.attendance === "PRESENT" ? "Present" : "Absent"}
                              tone={row.attendance === "PRESENT" ? "success" : "warning"}
                            />
                          ) : (
                            <span className="text-sm text-[var(--issm-muted)]">—</span>
                          )}
                        </td>
                        <td className={PLACEMENT_TD}>
                          {row.final_selection === "SELECTED" ? (
                            <PlacementStatusBadge label="Final Cleared" tone="success" />
                          ) : row.final_selection === "NOT_SELECTED" ? (
                            <PlacementStatusBadge label="Not Cleared" tone="warning" />
                          ) : row.final_selection === "WAITLISTED" ? (
                            <PlacementStatusBadge label="Waitlisted" tone="info" />
                          ) : (
                            <span className="text-sm text-[var(--issm-muted)]">—</span>
                          )}
                        </td>
                        <td className={`${PLACEMENT_TD} text-right`}>
                          <div className="flex items-center justify-end gap-2">
                            {candidate && canMarkParticipating ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={actionPending}
                                onClick={() => markParticipating([row.student_id])}
                              >
                                Mark Participating
                              </Button>
                            ) : null}
                            {action ? (
                              <PlacementMoreMenu label={`Actions for ${row.full_name || "student"}`}>
                                <Link
                                  href={action.href}
                                  className="rounded-md px-2 py-2 text-sm hover:bg-[var(--issm-bg)]"
                                >
                                  {action.label}
                                </Link>
                              </PlacementMoreMenu>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </PlacementTable>
            </div>

            <ul className="divide-y divide-[#E5E7EB] rounded-[14px] border border-[#E5E7EB] lg:hidden">
              {visibleRows.map((row) => {
                const round = roundByStudent.get(row.student_id) ?? null;
                const action = studentNextAction(row, { driveId, driveStatus, round, basePath });
                const status = driveRosterStatus(row);
                const profile = datasetById.get(row.student_id);
                const candidate = status === "Candidate";
                return (
                  <li key={row.student_id} className="space-y-2 px-3 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {candidate ? (
                          <input
                            type="checkbox"
                            checked={picked.includes(row.student_id)}
                            disabled={!canMarkParticipating || actionPending}
                            aria-label={`Select ${row.full_name || "student"}`}
                            className="mt-1 h-4 w-4"
                            onChange={(event) => {
                              setPicked((current) =>
                                event.target.checked
                                  ? [...current, row.student_id]
                                  : current.filter((id) => id !== row.student_id),
                              );
                            }}
                          />
                        ) : null}
                        <div>
                          <p className="text-sm font-semibold text-[#102A43]">
                            {row.full_name.trim() || "Name unavailable"}
                          </p>
                          <p className="text-xs text-[var(--issm-muted)]">
                            {row.register_number || "—"}
                          </p>
                        </div>
                      </div>
                      <PlacementStatusBadge label={status} tone={statusTone(status)} />
                    </div>
                    <dl className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-[var(--issm-muted)]">Campus</dt>
                        <dd>{profile?.campus || "—"}</dd>
                      </div>
                      <div>
                        <dt className="text-[var(--issm-muted)]">Specialization</dt>
                        <dd>{profile?.specialization || programmes[row.student_id] || "—"}</dd>
                      </div>
                    </dl>
                    <div className="flex flex-wrap gap-2">
                      {candidate && canMarkParticipating ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={actionPending}
                          onClick={() => markParticipating([row.student_id])}
                        >
                          Mark Participating
                        </Button>
                      ) : null}
                      {action ? (
                        <Button asChild size="sm" variant="outline">
                          <Link href={action.href}>{action.label}</Link>
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

        <PlacementTablePagination
          total={total}
          page={page}
          pageCount={pageCount}
          prevHref={hrefFor({ page: Math.max(1, page - 1) })}
          nextHref={hrefFor({ page: page + 1 })}
        />
      </PlacementStaffSurface>

      {attendanceOpen ? (
        <DriveAttendanceMark
          driveId={driveId}
          rows={attendanceRows}
          onClose={() => setAttendanceOpen(false)}
        />
      ) : null}

      {adding ? (
        <PlacementModal
          title="Add Students"
          description="Search and filter students, then add them to this drive. Applicant filters do not mark a student eligible."
          size="xl"
          contained
          onClose={() => setAdding(false)}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <p className="sr-only">Applicant filters do not mark a student eligible.</p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--issm-muted)]">
              <p>
                {addHits.length} {addHits.length === 1 ? "student" : "students"} available
              </p>
              <p>{addPicked.length} selected</p>
            </div>
            <label className="relative block">
              <span className="sr-only">Search students</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]" />
              <input
                className="h-10 w-full rounded-[10px] border border-[#E5E7EB] bg-white pl-9 pr-3 text-sm"
                placeholder="Search by name"
                value={addQuery}
                onChange={(event) => setAddQuery(event.target.value)}
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span>Campus</span>
                <select
                  className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-3"
                  value={addFilter.campusNotSet ? "NOT_SET" : (addFilter.campuses[0] ?? "")}
                  onChange={(event) => {
                    const chosen = event.target.value;
                    setAddFilter((current) => ({
                      ...current,
                      campuses:
                        chosen === "ALU" || chosen === "MUST"
                          ? [chosen as PlacementCampus]
                          : [],
                      campusNotSet: chosen === "NOT_SET",
                    }));
                  }}
                >
                  <option value="">All</option>
                  {PLACEMENT_CAMPUSES.map((campus) => (
                    <option key={campus} value={campus}>
                      {campus}
                    </option>
                  ))}
                  <option value="NOT_SET">Not Set</option>
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>Year</span>
                <select
                  className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-3"
                  value={addFilter.years[0] ?? ""}
                  onChange={(event) => {
                    const chosen = event.target.value;
                    setAddFilter((current) => ({
                      ...current,
                      years: PLACEMENT_YEARS.includes(chosen as PlacementYear)
                        ? [chosen as PlacementYear]
                        : [],
                    }));
                  }}
                >
                  <option value="">All</option>
                  {PLACEMENT_YEARS.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span>Specialization</span>
                <select
                  className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-3"
                  value={addFilter.specializations[0] ?? ""}
                  onChange={(event) => {
                    const chosen = event.target.value;
                    setAddFilter((current) => ({
                      ...current,
                      specializations: PLACEMENT_SPECIALIZATIONS.includes(
                        chosen as PlacementSpecialization,
                      )
                        ? [chosen as PlacementSpecialization]
                        : [],
                    }));
                  }}
                >
                  <option value="">All</option>
                  {PLACEMENT_SPECIALIZATIONS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAdvanced((open) => !open)}>
                {showAdvanced ? "Hide Advanced Filters" : "Advanced Filters"}
              </Button>
              {qualificationFilterIsActive({ ...addFilter, name: addQuery }) || addQuery ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setAddFilter(emptyQualificationFilter());
                    setAddQuery("");
                  }}
                >
                  Clear
                </Button>
              ) : null}
            </div>
            {showAdvanced ? (
              <PlacementStudentFilters
                value={addFilter}
                onChange={(next) => setAddFilter({ ...next, name: "" })}
              />
            ) : null}
            <div className="min-h-0 flex-1 overflow-y-auto rounded-[12px] border border-[#E5E7EB]">
              {addHits.length === 0 ? (
                <p className="px-4 py-6 text-sm text-[var(--issm-muted)]">
                  No students match these filters.
                </p>
              ) : (
                <PlacementTable>
                  <thead>
                    <tr className={PLACEMENT_TR_HEAD}>
                      <th className={PLACEMENT_TH}>
                        <span className="sr-only">Select</span>
                      </th>
                      <th className={PLACEMENT_TH}>Student</th>
                      <th className={PLACEMENT_TH}>Campus</th>
                      <th className={PLACEMENT_TH}>Year</th>
                      <th className={PLACEMENT_TH}>Specialization</th>
                    </tr>
                  </thead>
                  <tbody>
                    {addHits.map((student) => (
                      <tr key={student.studentId} className={PLACEMENT_TR_BODY}>
                        <td className={PLACEMENT_TD}>
                          <input
                            type="checkbox"
                            checked={addPicked.includes(student.studentId)}
                            aria-label={`Select ${student.name}`}
                            onChange={(event) =>
                              setAddPicked((current) =>
                                event.target.checked
                                  ? [...current, student.studentId]
                                  : current.filter((id) => id !== student.studentId),
                              )
                            }
                          />
                        </td>
                        <td className={PLACEMENT_TD}>
                          <p className="font-medium text-[#102A43]">{student.name}</p>
                        </td>
                        <td className={PLACEMENT_TD}>{placementCampusLabel(student.campus)}</td>
                        <td className={PLACEMENT_TD}>{placementDisplayValue(student.year)}</td>
                        <td className={PLACEMENT_TD}>
                          {placementDisplayValue(student.specialization)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </PlacementTable>
              )}
            </div>
            <PlacementModalFooter sticky className="shrink-0">
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={actionPending || addPicked.length === 0}
                onClick={() => markParticipating(addPicked)}
              >
                {actionPending ? "Adding…" : "Add Selected Students"}
              </Button>
            </PlacementModalFooter>
          </div>
        </PlacementModal>
      ) : null}
    </section>
  );
}
