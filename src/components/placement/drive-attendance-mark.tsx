"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { PlacementFeedback } from "@/components/placement/placement-ui";
import { PLACEMENT_ROW_ACTION, PLACEMENT_TD } from "@/components/placement/placement-table";
import { PlacementModal, PlacementModalFooter } from "@/components/placement/placement-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  attendanceTargetsForMarkAllPresent,
  emptyBulkSave,
  formatBulkSave,
  participatingAttendanceRows,
  recordBulkSave,
} from "@/lib/placement/hiring-flow";
import { markPlacementDriveAttendanceAction } from "@/server/actions/placement";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";

export function DriveAttendanceMark({
  driveId,
  rows,
  onClose,
}: {
  driveId: string;
  rows: PlacementStudentJourneyRow[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ok, setOk] = useState(true);
  const participants = participatingAttendanceRows(rows);
  const present = participants.filter((row) => row.attendance === "PRESENT").length;
  const absent = participants.filter((row) => row.attendance === "ABSENT").length;
  const unmarked = participants.filter((row) => row.attendance === "NONE").length;

  async function mark(studentIds: string[], status: "PRESENT" | "ABSENT") {
    if (studentIds.length === 0 || pending) return;
    setPending(true);
    setNotice(null);
    let tally = emptyBulkSave();
    for (const studentId of studentIds) {
      const current = participants.find((row) => row.student_id === studentId);
      if (!current || current.registration !== "REGISTERED" || current.attendance === status) continue;
      const body = new FormData();
      body.set("driveId", driveId);
      body.set("studentId", studentId);
      body.set("status", status);
      if (current.attendance !== "NONE") body.set("reason", reason);
      const result = await markPlacementDriveAttendanceAction(body);
      tally = recordBulkSave(tally, result.ok);
    }
    setPending(false);
    setOk(tally.failed === 0);
    setNotice(formatBulkSave(tally));
    if (tally.saved > 0) router.refresh();
  }

  return (
    <PlacementModal onClose={onClose} title="Mark Attendance" size="md">
      {participants.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">No participating students for attendance.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--issm-muted)]">
              Participating {participants.length} · Present {present} · Absent {absent} · Not Marked{" "}
              {unmarked}
            </p>
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                mark(
                  attendanceTargetsForMarkAllPresent(participants).map((row) => row.student_id),
                  "PRESENT",
                )
              }
            >
              Mark All Present
            </Button>
          </div>
          <label className="block text-xs text-[var(--issm-muted)]" htmlFor="attendance-reason">
            Correction reason
          </label>
          <Input
            id="attendance-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Required when changing a saved mark"
          />
          <AttendanceMarkTable participants={participants} pending={pending} onMark={mark} />
        </div>
      )}
      {notice ? <PlacementFeedback ok={ok} message={notice} /> : null}
      <PlacementModalFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </PlacementModalFooter>
    </PlacementModal>
  );
}

function AttendanceMarkTable({
  participants,
  pending,
  onMark,
}: {
  participants: PlacementStudentJourneyRow[];
  pending: boolean;
  onMark: (studentIds: string[], status: "PRESENT" | "ABSENT") => void;
}) {
  const columns = useMemo<IssmDataTableColumn<PlacementStudentJourneyRow>[]>(
    () => [
      {
        key: "student",
        label: "Student",
        getValue: (row) => row.full_name.trim() || "Name unavailable",
      },
      {
        key: "attendance",
        label: "Attendance",
        sortable: false,
        getValue: (row) => row.attendance,
      },
    ],
    [],
  );

  return (
    <div className="issm-placements-directory">
      <IssmDataTable
        tableId="placement-attendance-mark"
        rows={participants}
        columns={columns}
        getRowKey={(row) => row.student_id}
        emptyMessage="No participating students"
        searchPlaceholder="Search students"
        tableClassName="min-w-[560px]"
        renderRow={(row) => (
          <>
            <td className={`${PLACEMENT_TD} font-medium text-[var(--issm-navy)]`}>
              {row.full_name.trim() || "Name unavailable"}
            </td>
            <td className={PLACEMENT_TD}>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={row.attendance === "PRESENT" ? "default" : "outline"}
                  className={PLACEMENT_ROW_ACTION}
                  disabled={pending || row.attendance === "PRESENT"}
                  onClick={() => onMark([row.student_id], "PRESENT")}
                >
                  Present
                </Button>
                <Button
                  type="button"
                  variant={row.attendance === "ABSENT" ? "default" : "outline"}
                  className={PLACEMENT_ROW_ACTION}
                  disabled={pending || row.attendance === "ABSENT"}
                  onClick={() => onMark([row.student_id], "ABSENT")}
                >
                  Absent
                </Button>
              </div>
            </td>
          </>
        )}
      />
    </div>
  );
}
