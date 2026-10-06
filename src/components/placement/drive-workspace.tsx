"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search } from "lucide-react";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { DriveForm } from "@/components/placement/drive-form";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import { PlacementFeedback } from "@/components/placement/placement-ui";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PlacementTable,
  PlacementTablePagination,
  PLACEMENT_FILTER_SELECT,
  PLACEMENT_ROW_ACTION,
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
import { placementReadableLabel } from "@/lib/placement/display-label";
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
  type PlacementDriveStatus,
} from "@/types/placement";

type Row = Record<string, unknown>;

const DRIVE_FILTER_CONTROL = cn(PLACEMENT_FILTER_SELECT, "h-10 w-full min-w-0 rounded-[10px]");
const DRIVE_ICON_ACTION = "h-8 w-8 shrink-0 rounded-md p-0";
const DRIVE_ROW_ACTIONS =
  "flex flex-nowrap items-center justify-end gap-1.5 [&_summary]:h-8 [&_summary]:w-8 [&_summary]:shrink-0 [&_summary]:rounded-md";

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
  const [modal, setModal] = useState<
    { mode: "create" } | { mode: "edit" | "schedule"; row: Row } | null
  >(null);
  const [notice, setNotice] = useState<string | null>(null);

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
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-lg">Drives</CardTitle>
          {configured ? (
            <Button
              onClick={() => {
                setNotice(null);
                setModal({ mode: "create" });
              }}
              disabled={companies.length === 0}
            >
              <Plus className="h-4 w-4" aria-hidden />
              New Requirement
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {notice ? <PlacementFeedback ok message={notice} /> : null}
          {configured && companies.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">
              Add an active company before creating a drive.
            </p>
          ) : null}
          <form
            className="grid grid-cols-1 items-center gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2.5fr)_minmax(7.5rem,1fr)_minmax(10rem,2.45fr)_auto]"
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
            <div className="relative min-w-0 sm:col-span-2 lg:col-span-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]"
                aria-hidden
              />
              <Input
                name="search"
                defaultValue={search}
                placeholder="Search drive title or company"
                className="pl-9"
              />
            </div>
            <select
              name="status"
              defaultValue={status}
              className={DRIVE_FILTER_CONTROL}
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
              className={DRIVE_FILTER_CONTROL}
            >
              <option value="">All companies</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.label}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary" className="h-10 w-fit rounded-[10px] px-4">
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
            <PlacementTable minWidth={1424} className="[&_table]:table-fixed">
              <colgroup>
                <col className="w-[11rem]" />
                <col className="w-[13rem]" />
                <col className="w-[11rem]" />
                <col className="w-[12rem]" />
                <col className="w-[11rem]" />
                <col className="w-[9rem]" />
                <col className="w-[22rem]" />
              </colgroup>
              <thead>
                <tr className={PLACEMENT_TR_HEAD}>
                  <th className={PLACEMENT_TH}>Company</th>
                  <th className={PLACEMENT_TH}>Drive title</th>
                  <th className={PLACEMENT_TH}>Job role</th>
                  <th className={cn(PLACEMENT_TH, "whitespace-nowrap")}>Registration deadline</th>
                  <th className={cn(PLACEMENT_TH, "whitespace-nowrap")}>Drive date</th>
                  <th className={cn(PLACEMENT_TH, "w-[9rem] whitespace-nowrap")}>Status</th>
                  <th className={cn(PLACEMENT_TH_LAST, "academic-col-actions w-[22rem] whitespace-nowrap")}>
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const driveStatus = String(row.status) as PlacementDriveStatus;
                  return (
                    <tr key={String(row.id)} className={PLACEMENT_TR_BODY}>
                      <td className={PLACEMENT_TD}>{companyLabel(row)}</td>
                      <td className={PLACEMENT_TD}>{placementReadableLabel(String(row.title))}</td>
                      <td className={PLACEMENT_TD}>{String(row.job_role)}</td>
                      <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                        {formatDriveDateTime(asOptionalString(row.registration_deadline), timeZone)}
                      </td>
                      <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                        {formatDriveDateTime(asOptionalString(row.drive_start_at), timeZone)}
                      </td>
                      <td className={cn(PLACEMENT_TD, "w-[9rem] whitespace-nowrap")}>
                        <PlacementDriveStatusBadge status={driveStatus} className="whitespace-nowrap" />
                      </td>
                      <td className={cn(PLACEMENT_TD_LAST, "academic-col-actions w-[22rem] whitespace-nowrap")}>
                        <DriveActions
                          row={row}
                          basePath={basePath}
                          onEdit={() => {
                            setNotice(null);
                            setModal({ mode: "edit", row });
                          }}
                          onSchedule={() => {
                            setNotice(null);
                            setModal({ mode: "schedule", row });
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </PlacementTable>
          ) : null}

          <div className="px-3">
          <PlacementTablePagination
            total={total}
            page={page}
            pageCount={pageCount}
            prevHref={hrefFor({ page: Math.max(1, page - 1) })}
            nextHref={hrefFor({ page: page + 1 })}
          />
          </div>
        </CardContent>
      </Card>

      {modal ? (
        <DriveFormModal
          mode={modal.mode}
          row={modal.mode === "create" ? null : modal.row}
          companies={companies}
          timeZone={timeZone}
          onClose={() => setModal(null)}
          onSuccess={(message) => {
            setNotice(message);
            setModal(null);
          }}
        />
      ) : null}
    </div>
  );
}

function DriveFormModal({
  mode,
  row,
  companies,
  timeZone,
  onClose,
  onSuccess,
}: {
  mode: "create" | "edit" | "schedule";
  row: Row | null;
  companies: Array<{ id: string; label: string }>;
  timeZone: string | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const action = mode === "create" ? createPlacementDriveAction : updateDraftPlacementDriveAction;
  const [result, formAction, pending] = useActionState(
    async (_prev: PlacementActionResult | null, formData: FormData) => action(formData),
    null,
  );

  useEffect(() => {
    if (result?.ok) {
      onSuccess(result.message);
    }
  }, [result, onSuccess]);

  return (
    <PlacementModal
      title={mode === "schedule" ? "Schedule Drive" : mode === "edit" ? "Edit requirement" : "New Requirement"}
      size="lg"
      onClose={onClose}
    >
      <form action={formAction} className="space-y-4">
        {row?.id ? <input type="hidden" name="id" value={String(row.id)} /> : null}
        <DriveForm
          companies={companies}
          defaults={driveDefaults(row, timeZone)}
          result={result}
          variant={mode === "schedule" ? "schedule" : mode === "edit" ? "full" : "requirement"}
        />
        <PlacementModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || (mode === "create" && companies.length === 0)}>
            {pending ? "Saving..." : mode === "schedule" ? "Schedule Drive" : "Save"}
          </Button>
        </PlacementModalFooter>
      </form>
    </PlacementModal>
  );
}

function DriveActions({
  row,
  basePath,
  onEdit,
  onSchedule,
}: {
  row: Row;
  basePath: string;
  onEdit: () => void;
  onSchedule: () => void;
}) {
  const status = String(row.status) as PlacementDriveStatus;
  const id = String(row.id);

  return (
    <div className={DRIVE_ROW_ACTIONS}>
      <Button size="sm" variant="outline" className={PLACEMENT_ROW_ACTION} asChild>
        <Link href={`${basePath}/${id}`}>Manage</Link>
      </Button>
      {status === "DRAFT" ? (
        <Button
          size="sm"
          variant="outline"
          className={DRIVE_ICON_ACTION}
          onClick={onEdit}
          title="Edit"
          aria-label={`Edit ${String(row.title ?? "drive")}`}
        >
          <Pencil className="h-4 w-4" aria-hidden />
        </Button>
      ) : null}
      {status === "DRAFT" && !row.drive_start_at ? (
        <Button size="sm" variant="outline" className={PLACEMENT_ROW_ACTION} onClick={onSchedule}>
          Schedule Drive
        </Button>
      ) : null}
      {status === "DRAFT" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Open"
          title="Open drive"
          confirmMessage="Open this drive for registration? Make sure the candidate list and schedule are ready before continuing."
          action={openPlacementDriveAction}
        />
      ) : null}
      {status === "OPEN" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Close registration"
          title="Close registration"
          confirmMessage="Close registration for this drive?"
          action={closePlacementDriveRegistrationAction}
        />
      ) : null}
      {status === "REGISTRATION_CLOSED" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Start"
          title="Start drive"
          confirmMessage="Mark this drive as in progress?"
          action={startPlacementDriveAction}
        />
      ) : null}
      {status === "IN_PROGRESS" ? (
        <TransitionButton
          id={id}
          expectedStatus={status}
          label="Complete"
          title="Complete drive"
          confirmMessage="Mark this drive as completed?"
          action={completePlacementDriveAction}
        />
      ) : null}
      {status !== "COMPLETED" && status !== "CANCELLED" ? (
        <PlacementMoreMenu label={`More actions for ${String(row.title ?? "drive")}`}>
          <CancelButton id={id} expectedStatus={status} />
        </PlacementMoreMenu>
      ) : null}
    </div>
  );
}

function TransitionButton({
  id,
  expectedStatus,
  label,
  title,
  confirmMessage,
  action,
}: {
  id: string;
  expectedStatus: PlacementDriveStatus;
  label: string;
  title: string;
  confirmMessage: string;
  action: (formData: FormData) => Promise<PlacementActionResult>;
}) {
  return (
    <PlacementConfirmActionButton
      label={label}
      title={title}
      message={confirmMessage}
      fields={{ id, expectedStatus }}
      action={action}
      submitLabel={label}
      triggerVariant="outline"
      triggerClassName={PLACEMENT_ROW_ACTION}
    />
  );
}

function CancelButton({
  id,
  expectedStatus,
}: {
  id: string;
  expectedStatus: PlacementDriveStatus;
}) {
  return (
    <PlacementConfirmActionButton
      label="Cancel"
      title="Cancel drive"
      message="Cancelling permanently stops this drive. Provide a reason for the record."
      fields={{ id, expectedStatus }}
      action={cancelPlacementDriveAction}
      submitLabel="Confirm cancellation"
      destructive
      triggerVariant="ghost"
      triggerClassName={cn(
        PLACEMENT_ROW_ACTION,
        "text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/10",
      )}
    >
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Cancellation reason</span>
        <textarea
          name="reason"
          required
          minLength={3}
          rows={3}
          placeholder="Why is this drive cancelled?"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
      </label>
    </PlacementConfirmActionButton>
  );
}

function companyLabel(row: Row) {
  const nested = row.placement_companies;
  const rec = (Array.isArray(nested) ? nested[0] : nested) as Record<string, unknown> | undefined;
  if (rec && typeof rec === "object") {
    if (rec.company_name) {
      return placementReadableLabel(String(rec.company_name));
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
    applicationAudience: String(row.application_audience ?? "RESTRICTED"),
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
