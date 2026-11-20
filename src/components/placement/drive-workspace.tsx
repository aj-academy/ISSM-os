"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Eye,
  Lock,
  Pencil,
  Play,
  Plus,
  Rocket,
} from "lucide-react";
import { TableHeaderFilter } from "@/components/data-table";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn, IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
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
  PLACEMENT_ROW_ACTION,
  PLACEMENT_TD,
  PLACEMENT_TD_LAST,
} from "@/components/placement/placement-table";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { placementReadableLabel } from "@/lib/placement/display-label";
import { formatDriveDateTime, toDateTimeLocalValue } from "@/lib/placement/drive-lifecycle";
import {
  ACADEMICS_PLACEMENT_DRIVES,
  placementDriveManageHref,
} from "@/lib/placement/paths";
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

function formatRegistrationOpens(value: unknown, timeZone: string | null) {
  const iso = asOptionalString(value);
  if (!iso) return "Not set";
  return formatDriveDateTime(iso, timeZone);
}

export function DriveWorkspace({
  rows,
  total,
  page,
  pageSize,
  search,
  sort,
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
  sort: IssmDataTableSortState;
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
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const statusFilterOptions = PLACEMENT_DRIVE_STATUSES.map((item) => ({
    value: item,
    label: PLACEMENT_DRIVE_STATUS_LABELS[item],
  }));
  const companyFilterOptions = companies.map((company) => ({
    value: company.id,
    label: company.label,
  }));

  const columns = useMemo<IssmDataTableColumn<Row>[]>(
    () => [
      {
        key: "title",
        label: "Company",
        getValue: (row) => `${companyLabel(row)} ${String(row.title ?? "")}`,
      },
      { key: "job_role", label: "Role", getValue: (row) => String(row.job_role ?? "") },
      { key: "status", label: "Status", getValue: (row) => String(row.status ?? "") },
      {
        key: "application_audience",
        label: "Audience",
        sortable: false,
        getValue: (row) => String(row.application_audience ?? ""),
      },
      {
        key: "application_method",
        label: "Application",
        sortable: false,
        getValue: (row) => String(row.application_method ?? ""),
      },
      {
        key: "registration_opens_at",
        label: "Registration Opens",
        getValue: (row) => String(row.registration_opens_at ?? ""),
      },
      {
        key: "registration_deadline",
        label: "Registration Deadline",
        getValue: (row) => String(row.registration_deadline ?? ""),
      },
      {
        key: "drive_start_at",
        label: "Drive Date",
        getValue: (row) => String(row.drive_start_at ?? ""),
      },
      { key: "actions", label: "Actions", sortable: false, getValue: () => "" },
    ],
    [],
  );

  function applyQuery(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
    status?: string;
    companyId?: string;
  }) {
    const params = new URLSearchParams();
    if (next.page > 1) params.set("page", String(next.page));
    if (next.pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(next.pageSize));
    const term = next.search.trim();
    if (term) params.set("search", term);
    const nextStatus = next.status ?? status;
    if (nextStatus && nextStatus !== "ALL") params.set("status", nextStatus);
    const nextCompany = next.companyId ?? companyId;
    if (nextCompany) params.set("companyId", nextCompany);
    if (next.sort) {
      params.set("sortKey", next.sort.key);
      params.set("sortDirection", next.sort.direction);
    }
    const qs = params.toString();
    startTransition(() => {
      router.replace(qs ? `${basePath}?${qs}` : basePath, { scroll: false });
    });
  }

  function onServerQueryChange(query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    const run = () => applyQuery({ ...query, status, companyId });
    if (query.search !== search) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(run, 250);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    run();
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
          <TableHeaderFilter
            label="Company"
            value={companyId}
            allValue=""
            options={companyFilterOptions}
            onChange={(value) =>
              applyQuery({ page: 1, pageSize, search, sort, status, companyId: value })
            }
          />
          <TableHeaderFilter
            label="Status"
            value={status}
            options={statusFilterOptions}
            onChange={(value) =>
              applyQuery({ page: 1, pageSize, search, sort, status: value, companyId })
            }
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
                        <dt className="text-[var(--issm-muted)]">Registration Opens</dt>
                        <dd className="m-0">{formatRegistrationOpens(row.registration_opens_at, timeZone)}</dd>
                      </div>
                      <div>
                        <dt className="text-[var(--issm-muted)]">Registration Deadline</dt>
                        <dd className="m-0">
                          {formatDriveDateTime(asOptionalString(row.registration_deadline), timeZone)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[var(--issm-muted)]">Drive Date</dt>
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
          </>
        ) : null}

        {configured && !loadError && (rows.length > 0 || search || status !== "ALL" || companyId) ? (
          <div className="issm-placements-directory">
            <IssmDataTable
              tableId="placement-drives"
              mode="server"
              rows={rows}
              columns={columns}
              getRowKey={(row) => String(row.id)}
              serverTotal={total}
              serverPage={page}
              serverPageSize={pageSize}
              serverSearch={search}
              serverSort={sort}
              onServerQueryChange={onServerQueryChange}
              loading={pending}
              emptyMessage="No matching drives"
              tableClassName="min-w-[1440px]"
              renderRow={(row) => {
                const driveStatus = String(row.status) as PlacementDriveStatus;
                const audience = String(row.application_audience ?? "RESTRICTED");
                const method = String(row.application_method ?? "ISSM");
                return (
                  <>
                    <td className={cn(PLACEMENT_TD, "max-w-[16rem] whitespace-normal break-words align-top")}>
                      <p className="text-sm font-semibold text-[#102A43]">{companyLabel(row)}</p>
                      <p className="mt-0.5 text-xs text-[var(--issm-muted)]">
                        {placementReadableLabel(String(row.title))}
                      </p>
                    </td>
                    <td className={cn(PLACEMENT_TD, "max-w-[12rem] whitespace-normal break-words align-top")}>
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
                      {formatRegistrationOpens(row.registration_opens_at, timeZone)}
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
                  </>
                );
              }}
            />
          </div>
        ) : null}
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
  useActionResultToast(result);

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
      <form data-issm-confirm="update"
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
  const driveTitle = String(row.title ?? "drive");
  const manageHref = placementDriveManageHref(id, basePath);

  return (
    <div
      className={
        layout === "wrap"
          ? "flex flex-wrap items-center gap-2 [&_a]:h-11 [&_button]:h-11"
          : DRIVE_ROW_ACTIONS
      }
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Button size="sm" variant="outline" className={DRIVE_ICON_ACTION} asChild>
        <Link
          href={manageHref}
          title="View / Manage"
          aria-label={`View or manage ${driveTitle}`}
          onClick={(event) => event.stopPropagation()}
        >
          <Eye className="h-4 w-4" aria-hidden />
        </Link>
      </Button>
      {status === "DRAFT" ? (
        <Button
          size="sm"
          variant="outline"
          className={DRIVE_ICON_ACTION}
          onClick={(event) => {
            event.stopPropagation();
            onEdit();
          }}
          title="Edit"
          aria-label={`Edit ${driveTitle}`}
        >
          <Pencil className="h-4 w-4" aria-hidden />
        </Button>
      ) : null}
      {(status === "DRAFT" || status === "OPEN") && !row.drive_start_at ? (
        <Button
          size="sm"
          variant="outline"
          className={DRIVE_ICON_ACTION}
          onClick={(event) => {
            event.stopPropagation();
            onSchedule();
          }}
          title="Schedule"
          aria-label={`Schedule ${driveTitle}`}
        >
          <CalendarClock className="h-4 w-4" aria-hidden />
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
          icon={<Rocket className="h-4 w-4" aria-hidden />}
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
          icon={<Lock className="h-4 w-4" aria-hidden />}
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
          icon={<Play className="h-4 w-4" aria-hidden />}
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
          icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
        />
      ) : null}
      {status !== "COMPLETED" && status !== "CANCELLED" ? (
        <CancelButton id={id} expectedStatus={status} driveTitle={driveTitle} />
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
  icon,
}: {
  id: string;
  expectedStatus: PlacementDriveStatus;
  label: string;
  title: string;
  confirmMessage: string;
  action: (formData: FormData) => Promise<PlacementActionResult>;
  icon: ReactNode;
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
      triggerClassName={DRIVE_ICON_ACTION}
      triggerContent={icon}
    />
  );
}

function CancelButton({
  id,
  expectedStatus,
  driveTitle,
}: {
  id: string;
  expectedStatus: PlacementDriveStatus;
  driveTitle: string;
}) {
  return (
    <PlacementConfirmActionButton
      label={`Cancel drive ${driveTitle}`}
      triggerContent="Cancel drive"
      title="Cancel drive"
      message={`Cancel ${driveTitle}? Registrations and reports stay. This does not delete the drive. Provide a reason for the record.`}
      fields={{ id, expectedStatus }}
      recordId={id}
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
