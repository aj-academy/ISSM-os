"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PlacementAttendanceStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementSectionHeading,
  PlacementSummaryStats,
} from "@/components/placement/placement-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  markPlacementDriveAttendanceAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_ATTENDANCE_STATUS_LABELS,
  PLACEMENT_DRIVE_STATUS_LABELS,
  type PlacementAttendanceStatus,
  type PlacementDriveStatus,
} from "@/types/placement";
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
  basePath?: string;
}) {
  const router = useRouter();
  const driveId = String(drive.id);
  const status = String(drive.status) as PlacementDriveStatus;
  const canMark = status === "IN_PROGRESS";
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const selected = rows.find((row) => row.student_id === selectedStudentId) ?? null;
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      markPlacementDriveAttendanceAction(formData),
    null,
  );

  const pageStats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let unmarked = 0;
    for (const row of rows) {
      if (row.attendance_status === "PRESENT") present += 1;
      else if (row.attendance_status === "ABSENT") absent += 1;
      else unmarked += 1;
    }
    return { present, absent, unmarked };
  }, [rows]);

  function hrefFor(next: { page?: number; search?: string; filter?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("filter", next.filter ?? filter);
    return `${basePath}/${driveId}/attendance?${params.toString()}`;
  }

  const isCorrecting = Boolean(selected?.attendance_status);

  return (
    <div className="space-y-6">
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load attendance</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {!canMark ? (
        <div
          className="rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-[var(--issm-navy)]"
          role="status"
        >
          <p className="font-medium">Attendance marking is unavailable</p>
          <p className="mt-1 text-[var(--issm-muted)]">
            This drive is currently{" "}
            <span className="font-medium text-[var(--issm-navy)]">
              {PLACEMENT_DRIVE_STATUS_LABELS[status] ?? status}
            </span>
            . Mark Present or Absent only while the drive status is In progress.
          </p>
        </div>
      ) : null}

      <PlacementSummaryStats
        items={[
          { label: "Present (this page)", value: pageStats.present },
          { label: "Absent (this page)", value: pageStats.absent },
          { label: "Unmarked (this page)", value: pageStats.unmarked },
          { label: "Total", value: total },
        ]}
      />

      <Card>
        <CardHeader>
          <PlacementSectionHeading
            title="Attendance roster"
            description="Built from REGISTERED students. NOT_INTERESTED students are excluded."
          />
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            className="grid gap-3 sm:grid-cols-[1fr_180px_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              router.push(
                hrefFor({
                  page: 1,
                  search: String(form.get("search") ?? ""),
                  filter: String(form.get("filter") ?? "ALL"),
                }),
              );
            }}
          >
            <Input
              name="search"
              defaultValue={search}
              placeholder="Search register number or name"
            />
            <select
              name="filter"
              defaultValue={filter}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All roster</option>
              <option value="PRESENT">Present</option>
              <option value="ABSENT">Absent</option>
              <option value="UNMARKED">Not marked</option>
            </select>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>

          {configured && rows.length === 0 && !loadError ? (
            <PlacementEmptyState
              title={
                search || filter !== "ALL"
                  ? "No records match this filter"
                  : "No registered students yet"
              }
              description={
                search || filter !== "ALL"
                  ? "Try clearing search or switching the attendance filter."
                  : "Attendance roster appears after students register for this drive."
              }
              actionHint={
                canMark
                  ? "Mark Present or Absent once students appear on this roster."
                  : undefined
              }
            />
          ) : null}

          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Register no.</th>
                    <th className="px-2 py-2 font-medium">Student</th>
                    <th className="px-2 py-2 font-medium">Attendance</th>
                    <th className="px-2 py-2 font-medium">Marked at</th>
                    <th className="px-2 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.registration_id} className="border-b">
                      <td className="px-2 py-2">{row.register_number || "—"}</td>
                      <td className="px-2 py-2">{row.full_name || "—"}</td>
                      <td className="px-2 py-2">
                        <PlacementAttendanceStatusBadge status={row.attendance_status} />
                      </td>
                      <td className="px-2 py-2">
                        {row.marked_at ? new Date(row.marked_at).toLocaleString() : "—"}
                      </td>
                      <td className="px-2 py-2">
                        <Button
                          size="sm"
                          variant={row.attendance_status ? "secondary" : "default"}
                          disabled={!canMark}
                          onClick={() => setSelectedStudentId(row.student_id)}
                        >
                          {row.attendance_status ? "Correct" : "Mark"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <p>
              {total} record{total === 1 ? "" : "s"} · page {page} of {pageCount}
            </p>
            <div className="flex gap-2">
              <Button asChild size="sm" variant="outline" disabled={page <= 1}>
                <Link href={hrefFor({ page: Math.max(1, page - 1) })}>Previous</Link>
              </Button>
              <Button asChild size="sm" variant="outline" disabled={page >= pageCount}>
                <Link href={hrefFor({ page: page + 1 })}>Next</Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {selected && canMark ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {isCorrecting ? "Correct attendance" : "Mark attendance"}
            </CardTitle>
            <CardDescription>
              {selected.register_number} · {selected.full_name}
              {selected.attendance_status
                ? ` · current: ${PLACEMENT_ATTENDANCE_STATUS_LABELS[selected.attendance_status]}`
                : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={formAction} className="space-y-4">
              <input type="hidden" name="driveId" value={driveId} />
              <input type="hidden" name="studentId" value={selected.student_id} />
              <label className="block space-y-1 text-sm">
                <span className="text-muted-foreground">Remarks (optional)</span>
                <Input name="remarks" defaultValue={selected.remarks ?? ""} maxLength={2000} />
              </label>
              {isCorrecting ? (
                <div className="space-y-2">
                  <label className="block space-y-1 text-sm">
                    <span className="text-muted-foreground">Correction reason (required)</span>
                    <Input
                      name="reason"
                      required
                      minLength={1}
                      maxLength={500}
                      placeholder="Why is this attendance being changed?"
                    />
                  </label>
                  <p className="text-xs text-[var(--issm-muted)]">
                    A correction reason is required whenever you change an already marked
                    attendance status.
                  </p>
                </div>
              ) : null}
              {result ? (
                <PlacementFeedback ok={result.ok} message={result.message} />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  name="status"
                  value="PRESENT"
                  disabled={pending}
                  variant="default"
                >
                  {pending
                    ? "Saving…"
                    : isCorrecting
                      ? "Correct to Present"
                      : "Mark Present"}
                </Button>
                <Button
                  type="submit"
                  name="status"
                  value="ABSENT"
                  disabled={pending}
                  variant="outline"
                  className="border-[var(--issm-danger)]/40 text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/10"
                >
                  {pending
                    ? "Saving…"
                    : isCorrecting
                      ? "Correct to Absent"
                      : "Mark Absent"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setSelectedStudentId(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
