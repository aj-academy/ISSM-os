"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DriveForm } from "@/components/placement/drive-form";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementTable,
  PlacementTablePagination,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
  PLACEMENT_ROW_ACTIONS_CELL,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
  PLACEMENT_TH,
  PLACEMENT_TH_LAST,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
import { cn } from "@/lib/utils";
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
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";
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
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-lg">Drive list</CardTitle>
          </div>
          {configured ? (
            <Button
              onClick={() => {
                setCurrent(null);
                setMode("create");
              }}
              disabled={companies.length === 0}
            >
              Create drive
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
            <Input
              name="search"
              defaultValue={search}
              placeholder="Search drive title or company"
            />
            <select
              name="status"
              defaultValue={status}
              className={PLACEMENT_FILTER_SELECT}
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
              className={PLACEMENT_FILTER_SELECT}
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
            <PlacementTable minWidth={960}>
              <thead>
                <tr className={PLACEMENT_TR_HEAD}>
                  <th className={PLACEMENT_TH}>Drive code</th>
                  <th className={PLACEMENT_TH}>Company</th>
                  <th className={PLACEMENT_TH}>Drive title</th>
                  <th className={PLACEMENT_TH}>Job role</th>
                  <th className={PLACEMENT_TH}>Registration deadline</th>
                  <th className={PLACEMENT_TH}>Drive date</th>
                  <th className={PLACEMENT_TH}>Status</th>
                  <th className={PLACEMENT_TH_LAST}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const driveStatus = String(row.status) as PlacementDriveStatus;
                  return (
                    <tr key={String(row.id)} className={PLACEMENT_TR_BODY}>
                      <td className={PLACEMENT_TD}>{String(row.drive_code)}</td>
                      <td className={PLACEMENT_TD}>{companyLabel(row)}</td>
                      <td className={PLACEMENT_TD}>{String(row.title)}</td>
                      <td className={PLACEMENT_TD}>{String(row.job_role)}</td>
                      <td className={PLACEMENT_TD}>
                        {formatDriveDateTime(asOptionalString(row.registration_deadline), timeZone)}
                      </td>
                      <td className={PLACEMENT_TD}>
                        {formatDriveDateTime(asOptionalString(row.drive_start_at), timeZone)}
                      </td>
                      <td className={PLACEMENT_TD}>
                        <PlacementDriveStatusBadge status={driveStatus} />
                      </td>
                      <td className={PLACEMENT_TD_LAST}>
                        <DriveActions
                          row={row}
                          basePath={basePath}
                          onEdit={() => {
                            setCurrent(row);
                            setMode("edit");
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </PlacementTable>
          ) : null}

          <PlacementTablePagination
            total={total}
            page={page}
            pageCount={pageCount}
            prevHref={hrefFor({ page: Math.max(1, page - 1) })}
            nextHref={hrefFor({ page: page + 1 })}
          />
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
}: {
  row: Row;
  basePath: string;
  onEdit: () => void;
}) {
  const status = String(row.status) as PlacementDriveStatus;
  const id = String(row.id);

  return (
    <div className={PLACEMENT_ROW_ACTIONS_CELL}>
      <Button size="sm" variant="outline" className={PLACEMENT_ROW_ACTION} asChild>
        <Link href={`${basePath}/${id}`}>Manage</Link>
      </Button>
      {status === "DRAFT" ? (
        <Button size="sm" variant="outline" className={PLACEMENT_ROW_ACTION} onClick={onEdit}>
          Edit
        </Button>
      ) : null}
      {status === "DRAFT" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Open"
          confirmMessage="Open this drive for registration? Students are not invited in this phase. A current eligibility snapshot is required."
          action={openPlacementDriveAction}
          variant="outline"
        />
      ) : null}
      {status === "OPEN" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Close registration"
          confirmMessage="Close registration for this drive?"
          action={closePlacementDriveRegistrationAction}
          variant="outline"
        />
      ) : null}
      {status === "REGISTRATION_CLOSED" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Start"
          confirmMessage="Mark this drive as in progress?"
          action={startPlacementDriveAction}
          variant="outline"
        />
      ) : null}
      {status === "IN_PROGRESS" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Complete"
          confirmMessage="Mark this drive as completed?"
          action={completePlacementDriveAction}
          variant="outline"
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
  variant = "ghost",
}: {
  id: string;
  expectedStatus: PlacementDriveStatus;
  label: string;
  confirmMessage: string;
  action: (formData: FormData) => Promise<PlacementActionResult>;
  variant?: "ghost" | "outline" | "default";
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
      <Button
        size="sm"
        variant={variant}
        type="submit"
        className={PLACEMENT_ROW_ACTION}
        disabled={pending}
      >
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
      <Button
        size="sm"
        variant="ghost"
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          PLACEMENT_ROW_ACTION,
          "text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/10",
        )}
      >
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
      <div className="flex gap-1.5">
        <Button
          size="sm"
          type="submit"
          disabled={pending}
          className={cn(
            PLACEMENT_ROW_ACTION,
            "bg-[var(--issm-danger)] text-white hover:bg-[var(--issm-danger)]/90",
          )}
        >
          {pending ? "Working..." : "Confirm cancel"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          type="button"
          className={PLACEMENT_ROW_ACTION}
          onClick={() => setOpen(false)}
        >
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
