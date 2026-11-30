"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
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
} from "@/components/placement/placement-table";
import {
  CheckCircle2,
  Plus,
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
  input: {
    filter: DriveStudentFilter;
    q: string;
    page: number;
    pageSize: number;
    campus: string;
    specialization: string;
    sort: IssmDataTableSortState;
  },
) {
  const params = new URLSearchParams();
  if (input.filter !== "ALL") params.set("studentsFilter", input.filter);
  if (input.q) params.set("studentsQ", input.q);
  if (input.page > 1) params.set("studentsPage", String(input.page));
  if (input.pageSize !== DEFAULT_PAGE_SIZE) params.set("studentsPageSize", String(input.pageSize));
  if (input.campus) params.set("studentsCampus", input.campus);
  if (input.specialization) params.set("studentsSpec", input.specialization);
  if (input.sort) {
    params.set("studentsSortKey", input.sort.key);
    params.set("studentsSortDirection", input.sort.direction);
  }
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
  rosterIds = [],
  attendanceRows = [],
  rounds,
  programmes = {},
  total,
  page,
  pageSize,
  filter,
  search,
  campus,
  specialization,
  sortKey,
  sortDirection,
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
  rosterIds?: string[];
  attendanceRows?: PlacementStudentJourneyRow[];
  rounds: StudentRoundContext[];
  programmes?: Record<string, string>;
  total: number;
  page: number;
  pageSize: number;
  applicationMethod?: string;
  companyFormOpenedStudentIds?: string[];
  filter: DriveStudentFilter;
  search: string;
  campus: string;
  specialization: string;
  sortKey: string;
  sortDirection: "asc" | "desc";
  metrics?: { candidates: number; participating: number; present: number; selected: number };
  eligibleIds?: string[];
  manualIds?: string[];
  loadError?: string;
  dataset?: ConsolidatedStudent[];
  basePath?: string;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const participationFilterOptions = DRIVE_STUDENT_FILTERS.filter((item) => item !== "ALL").map(
    (item) => ({
      value: item,
      label: DRIVE_STUDENT_FILTER_LABELS[item],
    }),
  );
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
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sort = useMemo<IssmDataTableSortState>(
    () => (sortKey && sortDirection ? { key: sortKey, direction: sortDirection } : null),
    [sortKey, sortDirection],
  );

  const roundByStudent = new Map(rounds.map((round) => [round.studentId, round]));
  const eligible = useMemo(() => new Set(eligibleIds), [eligibleIds]);
  const manual = useMemo(() => new Set(manualIds), [manualIds]);
  const formOpened = useMemo(() => new Set(companyFormOpenedStudentIds), [companyFormOpenedStudentIds]);
  const datasetById = useMemo(() => new Map(dataset.map((student) => [student.studentId, student])), [dataset]);
  const onRosterIds = useMemo(
    () => new Set(rosterIds.length > 0 ? rosterIds : rows.map((row) => row.student_id)),
    [rosterIds, rows],
  );
  const canAdd = driveStatus === "OPEN";
  const canMarkParticipating = driveStatus === "OPEN";
  const canMarkAttendance = driveStatus === "IN_PROGRESS";

  const visibleRows = rows;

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
    return dataset.filter(
      (student) => !onRosterIds.has(student.studentId) && matchesQualificationFilter(student, addFilter),
    );
  }, [addFilter, dataset, onRosterIds]);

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
    const accepted = await ask("UPDATE", {
      title: "Add these students to the drive?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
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
    report(result, {
      partial: result.ok && failedIds.length > 0 && saved > 0,
      error: "Unable to update drive participation. Please try again.",
    });
    // Always refresh: successes update Participating; eligibility failures clear stale Candidates.
    setPicked((current) => current.filter((id) => failedIds.includes(id)));
    setAddPicked((current) => current.filter((id) => failedIds.includes(id)));
    if (failedIds.length === 0) setAdding(false);
    if (saved > 0 || result.ok || failedIds.length > 0) {
      router.refresh();
    }
  }

  function rosterQuery(next: {
    filter?: DriveStudentFilter;
    q?: string;
    page?: number;
    pageSize?: number;
    campus?: string;
    specialization?: string;
    sort?: IssmDataTableSortState;
  }) {
    return studentsHref(driveId, basePath, {
      filter: next.filter ?? filter,
      q: next.q ?? search,
      page: next.page ?? page,
      pageSize: next.pageSize ?? pageSize,
      campus: next.campus ?? campus,
      specialization: next.specialization ?? specialization,
      sort: "sort" in next ? (next.sort ?? null) : sort,
    });
  }

  function navigate(next: {
    filter?: DriveStudentFilter;
    q?: string;
    page?: number;
    pageSize?: number;
    campus?: string;
    specialization?: string;
    sort?: IssmDataTableSortState;
  }) {
    startTransition(() => {
      router.push(rosterQuery({ ...next, page: next.page ?? 1 }));
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () =>
      navigate({
        page: query.page,
        pageSize: query.pageSize,
        q: query.search,
        sort: query.sort,
        filter,
        campus,
        specialization,
      });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  const columns = useMemo<IssmDataTableColumn<PlacementStudentJourneyRow>[]>(
    () => [
      { key: "select", label: "Select", sortable: false, getValue: () => "" },
      {
        key: "full_name",
        label: "Student",
        getValue: (row) => `${row.full_name} ${row.register_number}`,
      },
      {
        key: "campus",
        label: "Campus",
        getValue: (row) => datasetById.get(row.student_id)?.campus ?? "",
      },
      {
        key: "year",
        label: "Year",
        getValue: (row) => datasetById.get(row.student_id)?.year ?? "",
      },
      {
        key: "specialization",
        label: "Specialization",
        getValue: (row) =>
          datasetById.get(row.student_id)?.specialization || programmes[row.student_id] || "",
      },
      {
        key: "participation",
        label: "Participation",
        getValue: (row) => driveRosterStatus(row),
      },
      {
        key: "attendance",
        label: "Attendance",
        getValue: (row) => (row.attendance === "NONE" ? "" : row.attendance),
      },
      {
        key: "final_selection",
        label: "Final Result",
        getValue: (row) => (row.final_selection === "NONE" ? "" : row.final_selection),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [datasetById, programmes],
  );
  const narrowed = Boolean(search) || filter !== "ALL" || Boolean(campus) || Boolean(specialization);
  const addColumns = useMemo<IssmDataTableColumn<ConsolidatedStudent>[]>(
    () => [
      { key: "select", label: "Select", sortable: false, getValue: () => "" },
      { key: "name", label: "Student", getValue: (student) => student.name },
      {
        key: "campus",
        label: "Campus",
        getValue: (student) => (student.campus ? placementCampusLabel(student.campus) : ""),
      },
      {
        key: "year",
        label: "Year",
        getValue: (student) => placementDisplayValue(student.year),
      },
      {
        key: "specialization",
        label: "Specialization",
        getValue: (student) => placementDisplayValue(student.specialization),
      },
    ],
    [],
  );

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
        <PlacementToolbar className="lg:grid lg:grid-cols-[minmax(7rem,1fr)_minmax(8rem,1.2fr)_auto] lg:items-end">
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">Campus</span>
            <select
              className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
              value={campus}
              onChange={(event) => navigate({ page: 1, campus: event.target.value })}
            >
              <option value="">All</option>
              {PLACEMENT_CAMPUSES.map((option) => (
                <option key={option} value={option}>
                  {option}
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
              value={specialization}
              onChange={(event) => navigate({ page: 1, specialization: event.target.value })}
            >
              <option value="">All</option>
              {PLACEMENT_SPECIALIZATIONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <TableHeaderFilter
            label="Participation"
            value={filter}
            options={participationFilterOptions}
            onChange={(value) => navigate({ page: 1, filter: value as DriveStudentFilter })}
          />
          {canMarkParticipating ? (
            <label className="flex items-center gap-2 text-sm text-[var(--issm-ink)]">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allEligibleSelected}
                disabled={candidateIds.length === 0 || actionPending || !canMarkParticipating}
                aria-label="Select all eligible candidates on this page"
                className="h-4 w-4"
                onChange={(event) => toggleSelectAll(event.target.checked)}
              />
              Select page
            </label>
          ) : null}
        </PlacementToolbar>

        {loadError ? (
          <PlacementEmptyState icon={Users} title="Unable to load students" description={loadError} />
        ) : null}

        {!loadError && total === 0 && !narrowed ? (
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

        {!loadError && (total > 0 || narrowed) ? (
          <div className="issm-placements-directory">
            <IssmDataTable
              tableId="placement-drive-students"
              mode="server"
              rows={visibleRows}
              columns={columns}
              getRowKey={(row) => row.student_id}
              serverTotal={total}
              serverPage={page}
              serverPageSize={pageSize}
              serverSearch={search}
              serverSort={sort}
              onServerQueryChange={onServerQueryChange}
              loading={pending}
              emptyMessage="No students match these filters."
              searchPlaceholder="Search students…"
              tableClassName="min-w-[880px]"
              renderRow={(row) => {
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
                  <>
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
                  </>
                );
              }}
            />
          </div>
        ) : null}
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
              {qualificationFilterIsActive(addFilter) ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setAddFilter(emptyQualificationFilter())}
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
            <div className="issm-placements-directory min-h-0 flex-1">
              <IssmDataTable
                tableId="placement-drive-student-picker"
                rows={addHits}
                columns={addColumns}
                getRowKey={(student) => student.studentId}
                emptyMessage="No students match these filters."
                searchPlaceholder="Search by name"
                tableClassName="min-w-[640px]"
                renderRow={(student) => (
                  <>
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
                    <td className={PLACEMENT_TD}>{placementDisplayValue(student.specialization)}</td>
                  </>
                )}
              />
            </div>
            <PlacementModalFooter sticky className="shrink-0">
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={actionPending || addPicked.length === 0}
                onClick={() => markParticipating(addPicked)}
               loading={actionPending} loadingLabel="Adding…">
                Add Selected Students
              </Button>
            </PlacementModalFooter>
          </div>
        </PlacementModal>
      ) : null}
    </section>
  );
}
