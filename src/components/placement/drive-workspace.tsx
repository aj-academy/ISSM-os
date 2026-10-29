"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Briefcase, Pencil, Plus, Search } from "lucide-react";
import {
  DataTablePagination,
  DataTableSearch,
  TableHeaderFilter,
} from "@/components/data-table";
import { PlacementMoreMenu } from "@/components/placement/placement-more-menu";
import { DriveForm } from "@/components/placement/drive-form";
import {
  PlacementConfirmActionButton,
  PlacementModal,
  PlacementModalFooter,
} from "@/components/placement/placement-modal";
import {
  PlacementEmptyState,
  PlacementFeedback,
  PlacementPageHeader,
  PlacementStaffSurface,
  PlacementToolbar,
} from "@/components/placement/placement-ui";
import {
  PlacementApplicationMethodBadge,
  PlacementAudienceBadge,
  PlacementDriveStatusBadge,
} from "@/components/placement/placement-status-badge";
import {
  PlacementTable,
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
  const [pending, startTransition] = useTransition();
  const [modal, setModal] = useState<
    { mode: "create" } | { mode: "edit" | "schedule"; row: Row } | null
  >(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const statusFilterOptions = PLACEMENT_DRIVE_STATUSES.map((item) => ({
    value: item,
    label: PLACEMENT_DRIVE_STATUS_LABELS[item],
  }));
  const companyFilterOptions = companies.map((company) => ({
    value: company.id,
    label: company.label,
  }));

  function hrefFor(next: { page?: number; search?: string; status?: string; companyId?: string }) {
    const params = new URLSearchParams();
    params.set("page", String(next.page ?? page));
    params.set("pageSize", String(pageSize));
    params.set("search", next.search ?? search);
    params.set("status", next.status ?? status);
    params.set("companyId", next.companyId ?? companyId);
    return `${basePath}?${params.toString()}`;
  }

  function navigate(next: {
    page?: number;
    search?: string;
    status?: string;
    companyId?: string;
  }) {
    startTransition(() => {
      router.push(hrefFor(next));
    });
  }

  return (
    <div className="space-y-6">
      {!configured ? (
        <PlacementEmptyState
          icon={Briefcase}
          title="Database is not configured"
          description="Connect a development Supabase project and apply the Placement Drive Master migration before entering data."
        />
      ) : null}

      {configured && !timeZone ? (
        <PlacementEmptyState
          icon={Briefcase}
          title="Institution timezone required"
          description="Institution timezone must be configured before scheduling placement drives."
        />
      ) : null}

      {configured && loadError ? (
        <PlacementEmptyState
          icon={Briefcase}
          title="Unable to load drives"
          description={loadError}
        />
      ) : null}

      <PlacementStaffSurface className="space-y-4">
        <PlacementPageHeader
          title="Hiring Drives"
          description={configured ? `${total} requirements` : undefined}
          actions={
            configured ? (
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
            ) : null
          }
        />
        {notice ? <PlacementFeedback ok message={notice} /> : null}
        {configured && companies.length === 0 && !loadError ? (
          <PlacementEmptyState
            icon={Briefcase}
            title="Add a company first"
            description="Create an active company before opening a hiring requirement."
          />
        ) : null}
        <PlacementToolbar>
          <DataTableSearch
            key={`drive-search-${search}-${status}-${companyId}`}
            value={search}
            loading={pending}
            label="Search drives"
            placeholder="Search drive title or company"
            onChange={(value) => navigate({ page: 1, search: value, status, companyId })}
          />
        </PlacementToolbar>

        {configured && rows.length === 0 && !loadError && !search && status === "ALL" && !companyId ? (
          <PlacementEmptyState
            icon={Briefcase}
            title="No active drives"
            description="Create a hiring requirement to start a new placement opportunity."
            action={
              companies.length > 0 ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setNotice(null);
                    setModal({ mode: "create" });
                  }}
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  New Requirement
                </Button>
              ) : null
            }
          />
        ) : null}
        {configured &&
        rows.length === 0 &&
        !loadError &&
        (search || status !== "ALL" || companyId) ? (
          <PlacementEmptyState
            icon={Search}
            title="No matching drives"
            description="Try a different search, status, or company filter."
          />
        ) : null}

        {rows.length > 0 ? (
          <>
            <ul className="m-0 min-w-0 list-none space-y-3 p-0 min-[1025px]:hidden">
              {rows.map((row) => {
                const driveStatus = String(row.status) as PlacementDriveStatus;
                const audience = String(row.application_audience ?? "RESTRICTED");
                const method = String(row.application_method ?? "ISSM");
                return (
                  <li
                    key={String(row.id)}
                    className="min-w-0 rounded-lg border border-[#E5E7EB] bg-white p-3"
                  >
                    <p className="m-0 text-sm font-semibold text-[#102A43]">{companyLabel(row)}</p>
                    <p className="m-0 mt-0.5 text-sm text-[#102A43]">{String(row.job_role)}</p>
                    <p className="m-0 mt-0.5 text-xs text-[var(--issm-muted)]">
                      {placementReadableLabel(String(row.title))}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <PlacementDriveStatusBadge status={driveStatus} />
                      <PlacementAudienceBadge audience={audience} />
                      <PlacementApplicationMethodBadge method={method} />
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-[var(--issm-muted)]">Deadline</dt>
                        <dd className="m-0">
                          {formatDriveDateTime(asOptionalString(row.registration_deadline), timeZone)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[var(--issm-muted)]">Drive date</dt>
                        <dd className="m-0">
                          {formatDriveDateTime(asOptionalString(row.drive_start_at), timeZone)}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-3">
                      <DriveActions
                        layout="wrap"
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
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="hidden min-w-0 min-[1025px]:block">
          <PlacementTable minWidth={1280} className="[&_table]:table-fixed">
            <colgroup>
              <col className="w-[13rem]" />
              <col className="w-[11rem]" />
              <col className="w-[7.5rem]" />
              <col className="w-[8.5rem]" />
              <col className="w-[8rem]" />
              <col className="w-[10rem]" />
              <col className="w-[9.5rem]" />
              <col className="w-[18rem]" />
            </colgroup>
            <thead>
              <tr className={PLACEMENT_TR_HEAD}>
                <th className={PLACEMENT_TH}>
                  <TableHeaderFilter
                    label="Company"
                    value={companyId}
                    allValue=""
                    options={companyFilterOptions}
                    onChange={(value) => navigate({ page: 1, search, status, companyId: value })}
                  />
                </th>
                <th className={PLACEMENT_TH}>Role</th>
                <th className={cn(PLACEMENT_TH, "whitespace-nowrap")}>
                  <TableHeaderFilter
                    label="Status"
                    value={status}
                    options={statusFilterOptions}
                    onChange={(value) => navigate({ page: 1, search, status: value, companyId })}
                  />
                </th>
                <th className={cn(PLACEMENT_TH, "whitespace-nowrap")}>Audience</th>
                <th className={cn(PLACEMENT_TH, "whitespace-nowrap")}>Application</th>
                <th className={cn(PLACEMENT_TH, "whitespace-nowrap")}>Deadline</th>
                <th className={cn(PLACEMENT_TH, "whitespace-nowrap")}>Drive date</th>
                <th className={cn(PLACEMENT_TH_LAST, "academic-col-actions whitespace-nowrap")}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const driveStatus = String(row.status) as PlacementDriveStatus;
                const audience = String(row.application_audience ?? "RESTRICTED");
                const method = String(row.application_method ?? "ISSM");
                return (
                  <tr key={String(row.id)} className={PLACEMENT_TR_BODY}>
                    <td className={PLACEMENT_TD}>
                      <p className="text-sm font-semibold text-[#102A43]">{companyLabel(row)}</p>
                      <p className="mt-0.5 text-xs text-[var(--issm-muted)]">
                        {placementReadableLabel(String(row.title))}
                      </p>
                    </td>
                    <td className={PLACEMENT_TD}>
                      <span className="text-sm text-[#102A43]">{String(row.job_role)}</span>
                    </td>
                    <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                      <PlacementDriveStatusBadge status={driveStatus} className="whitespace-nowrap" />
                    </td>
                    <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                      <PlacementAudienceBadge audience={audience} />
                    </td>
                    <td className={cn(PLACEMENT_TD, "whitespace-nowrap")}>
                      <PlacementApplicationMethodBadge method={method} />
                    </td>
                    <td className={cn(PLACEMENT_TD, "whitespace-nowrap text-xs")}>
                      {formatDriveDateTime(asOptionalString(row.registration_deadline), timeZone)}
                    </td>
                    <td className={cn(PLACEMENT_TD, "whitespace-nowrap text-xs")}>
                      {formatDriveDateTime(asOptionalString(row.drive_start_at), timeZone)}
                    </td>
                    <td className={cn(PLACEMENT_TD_LAST, "academic-col-actions whitespace-nowrap")}>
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
            </div>
          </>
        ) : null}

        <div className="px-1">
          <DataTablePagination
            page={page}
            totalPages={pageCount}
            total={total}
            pending={pending}
            getPageHref={(nextPage) => hrefFor({ page: nextPage })}
          />
        </div>
      </PlacementStaffSurface>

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
      contained={mode !== "schedule"}
      onClose={onClose}
    >
      <form
        action={formAction}
        className={mode === "schedule" ? "space-y-4" : "flex min-h-0 flex-1 flex-col gap-4"}
      >
        {row?.id ? <input type="hidden" name="id" value={String(row.id)} /> : null}
        <div className={mode === "schedule" ? undefined : "min-h-0 flex-1 overflow-y-auto scrollbar-hidden"}>
          <DriveForm
            companies={companies}
            defaults={driveDefaults(row, timeZone)}
            result={result}
            variant={mode === "schedule" ? "schedule" : mode === "edit" ? "full" : "requirement"}
          />
        </div>
        <PlacementModalFooter
          sticky={mode !== "schedule"}
          className={mode === "schedule" ? undefined : "shrink-0"}
        >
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
  layout = "row",
}: {
  row: Row;
  basePath: string;
  onEdit: () => void;
  onSchedule: () => void;
  layout?: "row" | "wrap";
}) {
  const status = String(row.status) as PlacementDriveStatus;
  const id = String(row.id);

  return (
    <div
      className={
        layout === "wrap"
          ? "flex flex-wrap items-center gap-2 [&_a]:h-11 [&_button]:h-11"
          : DRIVE_ROW_ACTIONS
      }
    >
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
      {(status === "DRAFT" || status === "OPEN") && !row.drive_start_at ? (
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
    jdSource: String(row.jd_source ?? "TYPED"),
    jdPdfFileName: String(row.jd_pdf_file_name ?? ""),
    jdPdfSizeBytes: row.jd_pdf_size_bytes == null ? "" : String(row.jd_pdf_size_bytes),
    employmentType: String(row.employment_type ?? "FULL_TIME"),
    ctcMin: row.ctc_min == null ? "" : String(row.ctc_min),
    ctcMax: row.ctc_max == null ? "" : String(row.ctc_max),
    ctcCurrency: String(row.ctc_currency ?? "INR"),
    jobLocation: String(row.job_location ?? ""),
    workMode: String(row.work_mode ?? "ONSITE"),
    applicationAudience: String(row.application_audience ?? "RESTRICTED"),
    applicationMethod: String(row.application_method ?? "ISSM"),
    companyApplicationUrl: String(row.company_application_url ?? ""),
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
