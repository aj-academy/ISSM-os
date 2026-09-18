"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DriveForm } from "@/components/placement/drive-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatDriveDateTime, toDateTimeLocalValue } from "@/lib/placement/drive-lifecycle";
import {
  cancelPlacementDriveAction,
  closePlacementDriveRegistrationAction,
  completePlacementDriveAction,
  createPlacementDriveAction,
  openPlacementDriveAction,
  startPlacementDriveAction,
  updateDraftPlacementDriveAction,
  type PlacementActionResult,
} from "@/server/actions/placement";
import {
  PLACEMENT_DRIVE_STATUS_LABELS,
  PLACEMENT_DRIVE_STATUSES,
  PLACEMENT_EMPLOYMENT_TYPE_LABELS,
  PLACEMENT_WORK_MODE_LABELS,
  type PlacementDriveStatus,
  type PlacementEmploymentType,
  type PlacementWorkMode,
} from "@/types/placement";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";

type Row = Record<string, unknown>;

export function DriveWorkspace({
  rows,
  total,
  page,
  pageSize,
  search,
  status,
  companyId,
  companies,
  configured,
  loadError,
  timeZone,
  basePath = ACADEMICS_PLACEMENT_DRIVES,
}: {
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  companyId: string;
  companies: Array<{ id: string; label: string }>;
  configured: boolean;
  loadError?: string;
  timeZone: string | null;
  basePath?: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "create" | "edit" | "view">("list");
  const [current, setCurrent] = useState<Row | null>(null);
  const action = mode === "edit" ? updateDraftPlacementDriveAction : createPlacementDriveAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => action(formData),
    null,
  );

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  function hrefFor(next: { page?: number; search?: string; status?: string; companyId?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    params.set("companyId", next.companyId ?? companyId);
    return `${basePath}?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Drive Master is ready in code. Connect a development Supabase project and apply the
              Placement Drive Master migration before entering data.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && !timeZone ? (
        <Card>
          <CardHeader>
            <CardTitle>Institution timezone required</CardTitle>
            <CardDescription>
              Institution timezone must be configured before scheduling placement drives.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load drives</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Drives</CardTitle>
            <CardDescription>
              Institution-scoped Placement drives. Opening a drive does not invite students yet.
            </CardDescription>
          </div>
          {configured ? (
            <Button
              onClick={() => {
                setCurrent(null);
                setMode("create");
              }}
              disabled={companies.length === 0}
            >
              Add drive
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {configured && companies.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">
              Add an active company before creating a drive.
            </p>
          ) : null}
          <form
            className="grid gap-3 sm:grid-cols-[1fr_180px_1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              router.push(
                hrefFor({
                  page: 1,
                  search: String(form.get("search") ?? ""),
                  status: String(form.get("status") ?? "ALL"),
                  companyId: String(form.get("companyId") ?? ""),
                }),
              );
            }}
          >
            <Input name="search" defaultValue={search} placeholder="Search code, title, or role" />
            <select
              name="status"
              defaultValue={status}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All statuses</option>
              {PLACEMENT_DRIVE_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {PLACEMENT_DRIVE_STATUS_LABELS[item]}
                </option>
              ))}
            </select>
            <select
              name="companyId"
              defaultValue={companyId}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All companies</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.label}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>

          {configured && rows.length === 0 && !loadError && !search && status === "ALL" && !companyId ? (
            <p className="text-sm text-muted-foreground">No placement drives available.</p>
          ) : null}
          {configured &&
          rows.length === 0 &&
          !loadError &&
          (search || status !== "ALL" || companyId) ? (
            <p className="text-sm text-muted-foreground">No records match this filter.</p>
          ) : null}

          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Drive Code</th>
                    <th className="py-2 pr-3 font-medium">Company</th>
                    <th className="py-2 pr-3 font-medium">Drive Title</th>
                    <th className="py-2 pr-3 font-medium">Job Role</th>
                    <th className="py-2 pr-3 font-medium">Registration Deadline</th>
                    <th className="py-2 pr-3 font-medium">Drive Date</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const driveStatus = String(row.status) as PlacementDriveStatus;
                    return (
                      <tr key={String(row.id)} className="border-b border-border/70">
                        <td className="py-3 pr-3">{String(row.drive_code)}</td>
                        <td className="py-3 pr-3">{companyLabel(row)}</td>
                        <td className="py-3 pr-3">{String(row.title)}</td>
                        <td className="py-3 pr-3">{String(row.job_role)}</td>
                        <td className="py-3 pr-3">
                          {formatDriveDateTime(asOptionalString(row.registration_deadline), timeZone)}
                        </td>
                        <td className="py-3 pr-3">
                          {formatDriveDateTime(asOptionalString(row.drive_start_at), timeZone)}
                        </td>
                        <td className="py-3 pr-3">
                          {PLACEMENT_DRIVE_STATUS_LABELS[driveStatus] ?? driveStatus}
                        </td>
                        <td className="py-3">
                          <DriveActions
                            row={row}
                            basePath={basePath}
                            onEdit={() => {
                              setCurrent(row);
                              setMode("edit");
                            }}
                            onView={() => {
                              setCurrent(row);
                              setMode("view");
                            }}
                          />
                        </td>
                      </tr>
                    );
                  })}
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

      {mode === "create" || mode === "edit" ? (
        <Card>
          <CardHeader>
            <CardTitle>{mode === "edit" ? "Edit draft drive" : "Create drive"}</CardTitle>
            <CardDescription>
              Only DRAFT drives can be edited. Fill registration and drive dates before opening.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={formAction} className="space-y-4">
              {current?.id ? <input type="hidden" name="id" value={String(current.id)} /> : null}
              <DriveForm
                companies={companies}
                defaults={driveDefaults(current, timeZone)}
                result={result}
                pending={pending}
              />
            </form>
          </CardContent>
        </Card>
      ) : null}

      {mode === "view" && current ? (
        <Card>
          <CardHeader>
            <CardTitle>Drive details</CardTitle>
            <CardDescription>
              {PLACEMENT_DRIVE_STATUS_LABELS[String(current.status) as PlacementDriveStatus] ??
                String(current.status)}
              . Material terms are locked after a drive leaves DRAFT.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <Detail label="Drive code" value={String(current.drive_code ?? "")} />
            <Detail label="Company" value={companyLabel(current)} />
            <Detail label="Title" value={String(current.title ?? "")} />
            <Detail label="Job role" value={String(current.job_role ?? "")} />
            <Detail
              label="Employment type"
              value={
                PLACEMENT_EMPLOYMENT_TYPE_LABELS[String(current.employment_type) as PlacementEmploymentType] ??
                String(current.employment_type ?? "—")
              }
            />
            <Detail
              label="Work mode"
              value={
                PLACEMENT_WORK_MODE_LABELS[String(current.work_mode) as PlacementWorkMode] ??
                String(current.work_mode ?? "—")
              }
            />
            <Detail label="CTC min" value={current.ctc_min == null ? "—" : String(current.ctc_min)} />
            <Detail label="CTC max" value={current.ctc_max == null ? "—" : String(current.ctc_max)} />
            <Detail label="Currency" value={String(current.ctc_currency ?? "INR")} />
            <Detail label="Job location" value={String(current.job_location ?? "")} />
            <Detail
              label="Registration opens"
              value={formatDriveDateTime(asOptionalString(current.registration_opens_at), timeZone)}
            />
            <Detail
              label="Registration deadline"
              value={formatDriveDateTime(asOptionalString(current.registration_deadline), timeZone)}
            />
            <Detail
              label="Drive start"
              value={formatDriveDateTime(asOptionalString(current.drive_start_at), timeZone)}
            />
            <Detail
              label="Drive end"
              value={formatDriveDateTime(asOptionalString(current.drive_end_at), timeZone)}
            />
            <div className="sm:col-span-2">
              <p className="text-muted-foreground">Job description</p>
              <p className="whitespace-pre-wrap">{asOptionalString(current.job_description) || "—"}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-muted-foreground">Internal notes</p>
              <p className="whitespace-pre-wrap">{asOptionalString(current.internal_notes) || "—"}</p>
            </div>
            {String(current.status) === "CANCELLED" ? (
              <div className="sm:col-span-2">
                <p className="text-muted-foreground">Cancellation reason</p>
                <p className="whitespace-pre-wrap">
                  {asOptionalString(current.cancellation_reason) || "—"}
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-muted-foreground">{label}</p>
      <p>{value}</p>
    </div>
  );
}

function DriveActions({
  row,
  basePath,
  onEdit,
  onView,
}: {
  row: Row;
  basePath: string;
  onEdit: () => void;
  onView: () => void;
}) {
  const status = String(row.status) as PlacementDriveStatus;
  const id = String(row.id);

  return (
    <div className="flex flex-wrap gap-2">
      {status === "DRAFT" ? (
        <Button size="sm" variant="outline" onClick={onEdit}>
          Edit
        </Button>
      ) : (
        <Button size="sm" variant="outline" onClick={onView}>
          View
        </Button>
      )}
      <Button size="sm" variant="outline" asChild>
        <Link href={`${basePath}/${id}/eligibility`}>Eligibility</Link>
      </Button>
      <Button size="sm" variant="outline" asChild>
        <Link href={`${basePath}/${id}/registrations`}>Registrations</Link>
      </Button>
      <Button size="sm" variant="outline" asChild>
        <Link href={`${basePath}/${id}/attendance`}>Attendance</Link>
      </Button>
      <Button size="sm" variant="outline" asChild>
        <Link href={`${basePath}/${id}/assessments`}>Assessments</Link>
        {" · "}
        <Link href={`${basePath}/${id}/selection-stages`}>Selection stages</Link>
      </Button>
      {status === "DRAFT" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Open Drive"
          confirmMessage="Open this drive for registration? Students are not invited in this phase. A current eligibility snapshot is required."
          action={openPlacementDriveAction}
        />
      ) : null}
      {status === "OPEN" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Close Registration"
          confirmMessage="Close registration for this drive?"
          action={closePlacementDriveRegistrationAction}
        />
      ) : null}
      {status === "REGISTRATION_CLOSED" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Start Drive"
          confirmMessage="Mark this drive as in progress?"
          action={startPlacementDriveAction}
        />
      ) : null}
      {status === "IN_PROGRESS" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Complete Drive"
          confirmMessage="Mark this drive as completed?"
          action={completePlacementDriveAction}
        />
      ) : null}
      {status !== "COMPLETED" && status !== "CANCELLED" ? (
        <CancelButton id={id} expectedStatus={status} />
      ) : null}
    </div>
  );
}

function TransitionButton({
  id,
  expectedStatus,
  label,
  confirmMessage,
  action,
}: {
  id: string;
  expectedStatus: PlacementDriveStatus;
  label: string;
  confirmMessage: string;
  action: (formData: FormData) => Promise<PlacementActionResult>;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => action(formData),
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
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="expectedStatus" value={expectedStatus} />
      <Button size="sm" variant="ghost" type="submit" disabled={pending}>
        {pending ? "Working..." : label}
      </Button>
      {result && !result.ok ? <p className="mt-1 text-xs text-destructive">{result.message}</p> : null}
    </form>
  );
}

function CancelButton({
  id,
  expectedStatus,
}: {
  id: string;
  expectedStatus: PlacementDriveStatus;
}) {
  const [open, setOpen] = useState(false);
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) =>
      cancelPlacementDriveAction(formData),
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
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="expectedStatus" value={expectedStatus} />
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

function companyLabel(row: Row) {
  const nested = row.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && typeof rec === "object") {
    if (rec.company_code && rec.company_name) {
      return `${String(rec.company_code)} — ${String(rec.company_name)}`;
    }
  }
  return "—";
}

function asOptionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function driveDefaults(row: Row | null, timeZone: string | null) {
  if (!row) return undefined;
  return {
    companyId: String(row.company_id ?? ""),
    driveCode: String(row.drive_code ?? ""),
    title: String(row.title ?? ""),
    jobRole: String(row.job_role ?? ""),
    jobDescription: String(row.job_description ?? ""),
    employmentType: String(row.employment_type ?? "FULL_TIME"),
    ctcMin: row.ctc_min == null ? "" : String(row.ctc_min),
    ctcMax: row.ctc_max == null ? "" : String(row.ctc_max),
    ctcCurrency: String(row.ctc_currency ?? "INR"),
    jobLocation: String(row.job_location ?? ""),
    workMode: String(row.work_mode ?? "ONSITE"),
    registrationOpensAt: timeZone
      ? toDateTimeLocalValue(asOptionalString(row.registration_opens_at), timeZone)
      : "",
    registrationDeadline: timeZone
      ? toDateTimeLocalValue(asOptionalString(row.registration_deadline), timeZone)
      : "",
    driveStartAt: timeZone ? toDateTimeLocalValue(asOptionalString(row.drive_start_at), timeZone) : "",
    driveEndAt: timeZone ? toDateTimeLocalValue(asOptionalString(row.drive_end_at), timeZone) : "",
    internalNotes: String(row.internal_notes ?? ""),
  };
}
