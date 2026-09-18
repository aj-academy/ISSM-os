"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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

function companyLabel(drive: Record<string, unknown>) {
  const nested = drive.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && rec.company_code && rec.company_name) {
    return `${String(rec.company_code)} — ${String(rec.company_name)}`;
  }
  return "—";
}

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

  function hrefFor(next: { page?: number; search?: string; filter?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("filter", next.filter ?? filter);
    return `${basePath}/${driveId}/attendance?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <p>
        <Link href={basePath} className="text-sm text-primary underline-offset-4 hover:underline">
          Back to drives
        </Link>
        {" · "}
        <Link
          href={`${basePath}/${driveId}/registrations`}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          Registrations
        </Link>
        {" · "}
        <Link
          href={`${basePath}/${driveId}/eligibility`}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          Eligibility
        </Link>
      </p>

      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load attendance</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{String(drive.title ?? "Drive")}</CardTitle>
          <CardDescription>
            {String(drive.drive_code ?? "")} · {companyLabel(drive)} ·{" "}
            {PLACEMENT_DRIVE_STATUS_LABELS[status] ?? status}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {canMark
            ? "Mark PRESENT or ABSENT for REGISTERED students only. Corrections require a reason."
            : "Attendance can be marked only while this drive is In progress."}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Attendance roster</CardTitle>
          <CardDescription>
            Built from REGISTERED students. NOT_INTERESTED students are excluded.
          </CardDescription>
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
            <p className="text-sm text-muted-foreground">
              {search || filter !== "ALL"
                ? "No records match this filter."
                : "No registered students found for this drive yet."}
            </p>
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
                        {row.attendance_status
                          ? PLACEMENT_ATTENDANCE_STATUS_LABELS[row.attendance_status]
                          : "Not marked"}
                      </td>
                      <td className="px-2 py-2">
                        {row.marked_at ? new Date(row.marked_at).toLocaleString() : "—"}
                      </td>
                      <td className="px-2 py-2">
                        <Button
                          size="sm"
                          variant="outline"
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
              {selected.attendance_status ? "Correct attendance" : "Mark attendance"}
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
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Status</span>
                  <select
                    name="status"
                    required
                    defaultValue={
                      selected.attendance_status === "PRESENT"
                        ? "ABSENT"
                        : selected.attendance_status === "ABSENT"
                          ? "PRESENT"
                          : "PRESENT"
                    }
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="PRESENT">Present</option>
                    <option value="ABSENT">Absent</option>
                  </select>
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Remarks (optional)</span>
                  <Input name="remarks" defaultValue={selected.remarks ?? ""} maxLength={2000} />
                </label>
              </div>
              {selected.attendance_status ? (
                <label className="block space-y-1 text-sm">
                  <span className="text-muted-foreground">Correction reason (required)</span>
                  <Input name="reason" required minLength={1} maxLength={500} />
                </label>
              ) : null}
              {result && !result.ok ? (
                <p className="text-sm text-[var(--issm-danger)]">{result.message}</p>
              ) : null}
              {result?.ok ? <p className="text-sm text-[var(--issm-green)]">{result.message}</p> : null}
              <div className="flex gap-2">
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving…" : "Save attendance"}
                </Button>
                <Button type="button" variant="secondary" onClick={() => setSelectedStudentId(null)}>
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
