"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import { PlacementAttendanceStatusBadge } from "@/components/placement/placement-status-badge";
import { CheckCircle2, UserCheck, UserX, Users } from "lucide-react";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementPageHeader,
  PlacementStaffSurface,
  PlacementSummaryStats,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import {
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
} from "@/components/placement/placement-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  closePlacementDriveRegistrationAction,
  markPlacementDriveAttendanceAction,
  startPlacementDriveAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_ATTENDANCE_STATUS_LABELS,
  PLACEMENT_DRIVE_STATUS_LABELS,
  type PlacementAttendanceStatus,
  type PlacementDriveStatus,
} from "@/types/placement";
import {
  emptyBulkSave,
  formatBulkSave,
  recordBulkSave,
  type PlacementAttendanceSummary,
} from "@/lib/placement/hiring-flow";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";

type RosterRow = {
  registration_id: string;
  student_id: string;
  register_number: string;
  full_name: string;
  registration_status: "REGISTERED";
  attendance_id: string | null;
  attendance_status: PlacementAttendanceStatus | null;
  marked_at: string | null;
  marked_by_user_id: string | null;
  remarks: string | null;
  campus?: string | null;
  specialization?: string | null;
};

export function AttendanceWorkspace({
  drive,
  rows,
  total,
  page,
  pageSize,
  search,
  filter,
  configured,
  loadError,
  summary = null,
  basePath = ACADEMICS_PLACEMENT_DRIVES,
}: {
  drive: Record<string, unknown>;
  rows: RosterRow[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  filter: string;
  configured: boolean;
  loadError?: string;
  summary?: PlacementAttendanceSummary | null;
  basePath?: string;
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const attendanceFilterOptions = [
    { value: "PRESENT", label: "Present" },
    { value: "ABSENT", label: "Absent" },
    { value: "UNMARKED", label: "Not Marked" },
  ];
  const driveId = String(drive.id);
  const status = String(drive.status) as PlacementDriveStatus;
  const canMark = status === "IN_PROGRESS";
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeOk, setNoticeOk] = useState(true);
  const [bulkPending, setBulkPending] = useState(false);
  const [bulkReason, setBulkReason] = useState("");
  const [rosterCampus, setRosterCampus] = useState("");
  const [rosterSpec, setRosterSpec] = useState("");
  const selected = rows.find((row) => row.student_id === selectedStudentId) ?? null;
  const counts = summary ?? {
    participating: total,
    present: rows.filter((row) => row.attendance_status === "PRESENT").length,
    absent: rows.filter((row) => row.attendance_status === "ABSENT").length,
    unmarked: rows.filter((row) => row.attendance_status == null).length,
    markPresent: rows
      .filter((row) => row.attendance_status !== "PRESENT")
      .map((row) => ({
        studentId: row.student_id,
        needsReason: row.attendance_status != null,
      })),
  };

  const campusOptions = useMemo(
    () =>
      Array.from(
        new Set(rows.map((row) => row.campus).filter((value): value is string => Boolean(value))),
      ).sort(),
    [rows],
  );
  const specOptions = useMemo(
    () =>
      Array.from(
        new Set(
          rows.map((row) => row.specialization).filter((value): value is string => Boolean(value)),
        ),
      ).sort(),
    [rows],
  );

  const visibleRows = useMemo(() => {
    return rows.filter((row) => {
      if (rosterCampus && (row.campus || "") !== rosterCampus) return false;
      if (rosterSpec && (row.specialization || "") !== rosterSpec) return false;
      return true;
    });
  }, [rosterCampus, rosterSpec, rows]);

  async function markAllPresent() {
    if (!canMark || bulkPending || counts.markPresent.length === 0) return;
    const accepted = await ask("UPDATE", {
      title: "Mark these students present?",
      message: "Are you sure you want to update this information?",
      confirmLabel: "Update",
    });
    if (!accepted) return;
    setBulkPending(true);
    setNotice(null);
    let tally = emptyBulkSave();
    for (const target of counts.markPresent) {
      const body = new FormData();
      body.set("driveId", driveId);
      body.set("studentId", target.studentId);
      body.set("status", "PRESENT");
      if (target.needsReason) body.set("reason", bulkReason);
      const result = await markPlacementDriveAttendanceAction(body);
      tally = recordBulkSave(tally, result.ok);
    }
    setBulkPending(false);
    setNoticeOk(tally.failed === 0);
    setNotice(formatBulkSave(tally));
    report(
      { ok: tally.failed === 0, message: formatBulkSave(tally) },
      { partial: tally.saved > 0 && tally.failed > 0, error: "Unable to save attendance. Please try again." },
    );
    if (tally.saved > 0) router.refresh();
  }

  const columns = useMemo<IssmDataTableColumn<RosterRow>[]>(
    () => [
      {
        key: "full_name",
        label: "Student",
        sortable: false,
        getValue: (row) => `${row.full_name} ${row.register_number}`,
      },
      { key: "campus", label: "Campus", sortable: false, getValue: (row) => row.campus ?? "" },
      {
        key: "specialization",
        label: "Specialization",
        sortable: false,
        getValue: (row) => row.specialization ?? "",
      },
      {
        key: "registration_status",
        label: "Participation",
        sortable: false,
        getValue: () => "Participating",
      },
      {
        key: "attendance_status",
        label: "Attendance",
        sortable: false,
        getValue: (row) => row.attendance_status ?? "",
      },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  function applyQuery(next: {
    page: number;
    pageSize: number;
    search: string;
    filter?: string;
  }) {
    const params = new URLSearchParams();
    if (next.page > 1) params.set("page", String(next.page));
    if (next.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(next.pageSize));
    const term = next.search.trim();
    if (term) params.set("search", term);
    const nextFilter = next.filter ?? filter;
    if (nextFilter && nextFilter !== "ALL") params.set("filter", nextFilter);
    const qs = params.toString();
    const href = `${basePath}/${driveId}/attendance`;
    startTransition(() => {
      router.replace(qs ? `${href}?${qs}` : href, { scroll: false });
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () => applyQuery({ page: query.page, pageSize: query.pageSize, search: query.search });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
  }

  return (
    <div className="space-y-4">
      {loadError ? (
        <PlacementEmptyState
          icon={Users}
          title="Unable to load attendance"
          description={loadError}
        />
      ) : null}

      {status === "DRAFT" ? (
        <p className="text-sm text-[var(--issm-muted)]">
          Attendance available when the drive reaches the required stage.
        </p>
      ) : null}

      {status !== "DRAFT" && !canMark ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-[var(--issm-navy)]"
          role="status"
        >
          <div>
            <p className="font-medium">Attendance marking is unavailable</p>
            <p className="mt-1 text-[var(--issm-muted)]">
              {PLACEMENT_DRIVE_STATUS_LABELS[status] ?? status}
            </p>
          </div>
          {status === "OPEN" ? (
            <PlacementConfirmActionButton
              label="Close registration"
              title="Close registration"
              message="Close registration for this drive?"
              fields={{ id: driveId, expectedStatus: status }}
              action={closePlacementDriveRegistrationAction}
              submitLabel="Close registration"
              triggerVariant="default"
            />
          ) : null}
          {status === "REGISTRATION_CLOSED" ? (
            <PlacementConfirmActionButton
              label="Start drive"
              title="Start drive"
              message="Mark this drive as in progress?"
              fields={{ id: driveId, expectedStatus: status }}
              action={startPlacementDriveAction}
              submitLabel="Start drive"
              triggerVariant="default"
            />
          ) : null}
        </div>
      ) : null}

      {status === "DRAFT" ? null : (
        <>
          <PlacementPageHeader
            title="Attendance"
            description="Mark attendance for participating students."
            actions={
              canMark ? (
                <Button
                  type="button"
                  disabled={bulkPending || counts.markPresent.length === 0}
                  onClick={markAllPresent}
                 loading={bulkPending} loadingLabel="Marking…">
                  Mark All Present
                </Button>
              ) : null
            }
          />

          <PlacementSummaryStats
            items={[
              { label: "Participating", value: counts.participating, icon: Users },
              { label: "Present", value: counts.present, icon: CheckCircle2 },
              { label: "Absent", value: counts.absent, icon: UserX },
              { label: "Not Marked", value: counts.unmarked, icon: UserCheck },
            ]}
          />

          {canMark && counts.markPresent.some((target) => target.needsReason) ? (
            <label className="block text-xs text-[var(--issm-muted)]" htmlFor="attendance-bulk-reason">
              Correction reason
              <Input
                id="attendance-bulk-reason"
                value={bulkReason}
                onChange={(event) => setBulkReason(event.target.value)}
                placeholder="Required when changing a saved mark"
                className="mt-1 max-w-md"
              />
            </label>
          ) : null}

          {notice ? <PlacementFeedback ok={noticeOk} message={notice} /> : null}

          <PlacementStaffSurface className="space-y-4">
            <PlacementToolbar className="lg:grid lg:grid-cols-[minmax(7rem,1fr)_minmax(8rem,1.1fr)_minmax(8rem,1fr)] lg:items-end">
              <label className="block min-w-0">
                <span className="mb-1 block text-xs font-medium text-[var(--issm-muted)]">
                  Campus
                </span>
                <select
                  className={`${PLACEMENT_FILTER_SELECT} h-10 w-full rounded-[10px] border-[#E5E7EB] bg-white`}
                  value={rosterCampus}
                  onChange={(event) => setRosterCampus(event.target.value)}
                >
                  <option value="">All</option>
                  {campusOptions.map((campus) => (
                    <option key={campus} value={campus}>
                      {campus}
                    </option>
                  ))}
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
                  {specOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <TableHeaderFilter
                label="Attendance"
                value={filter}
                options={attendanceFilterOptions}
                onChange={(value) => applyQuery({ page: 1, pageSize, search, filter: value })}
              />
            </PlacementToolbar>

            {configured && total === 0 && !loadError && !search && filter === "ALL" && !rosterCampus && !rosterSpec ? (
              <PlacementEmptyState
                icon={Users}
                title="No participating students yet"
                description="Students who confirm participation will appear here."
              />
            ) : null}

            {visibleRows.length > 0 ? (
              <ul className="divide-y divide-[#E5E7EB] rounded-[14px] border border-[#E5E7EB] md:hidden">
                  {visibleRows.map((row) => (
                    <li key={row.registration_id} className="space-y-2 px-3 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-[#102A43]">
                            {row.full_name || "—"}
                          </p>
                          <p className="text-xs text-[var(--issm-muted)]">
                            {row.register_number || "—"}
                          </p>
                        </div>
                        <PlacementAttendanceStatusBadge status={row.attendance_status} />
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className={PLACEMENT_ROW_ACTION}
                        disabled={!canMark}
                        onClick={() => {
                          setNotice(null);
                          setSelectedStudentId(row.student_id);
                        }}
                      >
                        {row.attendance_status ? "Correct" : "Mark"}
                      </Button>
                    </li>
                  ))}
                </ul>
            ) : null}

            {configured &&
            !loadError &&
            (total > 0 || search || filter !== "ALL" || rosterCampus || rosterSpec) ? (
              <div className="issm-placements-directory">
                <IssmDataTable
                  tableId="placement-drive-attendance"
                  mode="server"
                  rows={visibleRows}
                  columns={columns}
                  getRowKey={(row) => row.registration_id}
                  serverTotal={total}
                  serverPage={page}
                  serverPageSize={pageSize}
                  serverSearch={search}
                  serverSort={null}
                  onServerQueryChange={onServerQueryChange}
                  loading={pending}
                  emptyMessage="No students match these filters"
                  tableClassName="min-w-[780px]"
                  renderRow={(row) => (
                    <>
                      <td className={PLACEMENT_TD}>
                        <p className="font-semibold text-[#102A43]">{row.full_name || "—"}</p>
                        <p className="text-xs text-[var(--issm-muted)]">{row.register_number || "—"}</p>
                      </td>
                      <td className={PLACEMENT_TD}>{row.campus || "—"}</td>
                      <td className={PLACEMENT_TD}>{row.specialization || "—"}</td>
                      <td className={PLACEMENT_TD}>
                        <span className="text-sm text-[#173B67]">Participating</span>
                      </td>
                      <td className={PLACEMENT_TD}>
                        <PlacementAttendanceStatusBadge status={row.attendance_status} />
                      </td>
                      <td className={PLACEMENT_TD_LAST}>
                        <Button
                          size="sm"
                          variant="outline"
                          className={PLACEMENT_ROW_ACTION}
                          disabled={!canMark}
                          onClick={() => {
                            setNotice(null);
                            setSelectedStudentId(row.student_id);
                          }}
                        >
                          {row.attendance_status ? "Correct" : "Mark"}
                        </Button>
                      </td>
                    </>
                  )}
                />
              </div>
            ) : null}
          </PlacementStaffSurface>

          {selected && canMark ? (
            <AttendanceMarkModal
              driveId={driveId}
              row={selected}
              onClose={() => setSelectedStudentId(null)}
              onSuccess={(message) => {
                setNotice(message);
                setNoticeOk(true);
                setSelectedStudentId(null);
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function AttendanceMarkModal({
  driveId,
  row,
  onClose,
  onSuccess,
}: {
  driveId: string;
  row: RosterRow;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const isCorrecting = Boolean(row.attendance_status);
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      markPlacementDriveAttendanceAction(formData),
    null,
  );

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title={isCorrecting ? "Correct attendance" : "Mark attendance"}
      description={`${row.register_number} · ${row.full_name}${
        row.attendance_status
          ? ` · current: ${PLACEMENT_ATTENDANCE_STATUS_LABELS[row.attendance_status]}`
          : ""
      }`}
      size="sm"
      onClose={onClose}
    >
      <form data-issm-confirm="save" action={formAction} className="space-y-4">
        <input type="hidden" name="driveId" value={driveId} />
        <input type="hidden" name="studentId" value={row.student_id} />
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Remarks (optional)</span>
          <Input name="remarks" defaultValue={row.remarks ?? ""} maxLength={2000} />
        </label>
        {isCorrecting ? (
          <div className="space-y-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Correction reason (required)</span>
              <Input
                name="reason"
                required
                minLength={1}
                maxLength={500}
                placeholder="Why is this attendance being changed?"
              />
            </label>
            <p className="text-xs text-[var(--issm-muted)]">
              A correction reason is required whenever you change an already marked attendance
              status.
            </p>
          </div>
        ) : null}
        {result && !result.ok ? (
          <PlacementFeedback ok={false} message={result.message} />
        ) : null}
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            name="status"
            value="ABSENT"
            disabled={pending}
            variant="outline"
            className="border-[var(--issm-danger)]/40 text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/10"
          >
            {pending ? "Saving…" : isCorrecting ? "Correct to Absent" : "Mark Absent"}
          </Button>
          <Button type="submit" name="status" value="PRESENT" disabled={pending}>
            {pending ? "Saving…" : isCorrecting ? "Correct to Present" : "Mark Present"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}
