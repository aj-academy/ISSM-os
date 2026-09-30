"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  PlacementAssessmentOutcomeBadge,
  PlacementAttendanceStatusBadge,
  PlacementDriveStatusBadge,
  PlacementFinalSelectionResultBadge,
  PlacementJoiningStatusBadge,
  PlacementOfferStatusBadge,
  PlacementRegistrationStatusBadge,
  PlacementSelectionDecisionBadge,
  PlacementStatusBadge,
} from "@/components/placement/placement-status-badge";
import { PlacementModal } from "@/components/placement/placement-modal";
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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  hasActivePlacementReportFilters,
  PLACEMENT_REPORT_DATE_RANGE_ERROR,
  PLACEMENT_REPORT_SEARCH_MAX_LENGTH,
  PLACEMENT_REPORT_TYPE_LABELS,
  type PlacementReportsPageFilters,
  type PlacementReportsPageQuery,
  type PlacementReportType,
  placementCompanyDrivesHref,
  placementDriveStudentsHref,
  placementReportClearHref,
  placementReportsHref,
  placementReportSwitchHref,
} from "@/lib/placement/reports-page-query";
import { placementReportExportHref } from "@/lib/placement/reports-export";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementJourneyOfferSummary,
  PlacementReportFilterOptions,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import {
  PLACEMENT_COMPANY_STATUS_LABELS,
  PLACEMENT_COMPANY_STATUSES,
  PLACEMENT_DRIVE_STATUS_LABELS,
  PLACEMENT_DRIVE_STATUSES,
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_JOINING_STATUSES,
  PLACEMENT_OFFER_STATUS_LABELS,
  PLACEMENT_OFFER_STATUSES,
  type PlacementCompanyStatus,
} from "@/types/placement";

function companyTone(status: PlacementCompanyStatus): "success" | "neutral" {
  return status === "ACTIVE" ? "success" : "neutral";
}

function NumericCell({ value }: { value: number }) {
  return <td className={`${PLACEMENT_TD} text-right tabular-nums`}>{value}</td>;
}

function NumericHead({ children }: { children: string }) {
  return <th className={`${PLACEMENT_TH} text-right`}>{children}</th>;
}

export function ReportsWorkspace({
  query,
  total,
  companyRows,
  driveRows,
  studentRows,
  filterOptions,
  configured,
  loadError,
  basePath,
}: {
  query: PlacementReportsPageQuery;
  total: number;
  companyRows: PlacementCompanyReportRow[];
  driveRows: PlacementDriveReportRow[];
  studentRows: PlacementStudentJourneyRow[];
  filterOptions: PlacementReportFilterOptions;
  configured: boolean;
  loadError?: string;
  basePath: string;
}) {
  const { report, page, pageSize } = query;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const [offerDetail, setOfferDetail] = useState<PlacementStudentJourneyRow | null>(null);
  const filtered = hasActivePlacementReportFilters(report, query);
  const clearHref = placementReportClearHref({ report, pageSize, basePath });
  const canRender = configured && !loadError && !query.dateError;
  const exportHref =
    configured && !query.dateError
      ? placementReportExportHref({
          report: query.report,
          search: query.search,
          companyStatus: query.companyStatus,
          companyId: query.companyId,
          driveId: query.driveId,
          driveStatus: query.driveStatus,
          offerStatus: query.offerStatus,
          joiningStatus: query.joiningStatus,
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
        })
      : null;

  function pageHref(nextPage: number) {
    return placementReportsHref({ basePath, report, page: nextPage, pageSize, filters: query });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--issm-navy)]">Placement Reports</h2>
          <p className="mt-1 text-sm text-[var(--issm-muted)]">
            Review company, drive, and student placement outcomes.
          </p>
        </div>
        {exportHref ? (
          <Button asChild size="sm" variant="outline" className="h-9 shrink-0">
            <a href={exportHref}>
              <Download className="h-4 w-4" aria-hidden />
              Export CSV
            </a>
          </Button>
        ) : null}
      </div>

      <div
        role="tablist"
        aria-label="Report type"
        className="flex flex-wrap gap-2 border-b border-[var(--issm-line)] pb-3"
      >
        {(Object.keys(PLACEMENT_REPORT_TYPE_LABELS) as PlacementReportType[]).map((key) => {
          const selected = key === report;
          return (
            <Link
              key={key}
              role="tab"
              aria-selected={selected}
              href={placementReportSwitchHref({
                from: report,
                to: key,
                filters: query,
                pageSize,
                basePath,
              })}
              className={
                selected
                  ? "inline-flex h-9 items-center rounded-md bg-[var(--issm-brand)] px-3 text-sm font-semibold text-white"
                  : "inline-flex h-9 items-center rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm font-medium text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
              }
            >
              {PLACEMENT_REPORT_TYPE_LABELS[key]}
            </Link>
          );
        })}
      </div>

      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Connect a development Supabase project before loading Placement reports.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured ? (
        <ReportFilterBar
          key={pageHref(1)}
          query={query}
          filterOptions={filterOptions}
          clearHref={clearHref}
          filtered={filtered}
          basePath={basePath}
        />
      ) : null}

      {configured && query.dateError ? (
        <Card role="alert">
          <CardHeader>
            <CardTitle>Invalid drive date range</CardTitle>
            <CardDescription>{query.dateError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && !query.dateError && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load report</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {canRender && filtered && total === 0 ? (
        <FilteredEmptyState clearHref={clearHref} />
      ) : null}

      {canRender && !(filtered && total === 0) && report === "companies" ? (
        <CompanyReportTable
          rows={companyRows}
          drivesHrefFor={(companyId) =>
            placementCompanyDrivesHref({
              basePath,
              companyId,
              dateFrom: query.dateFrom,
              dateTo: query.dateTo,
              pageSize,
            })
          }
        />
      ) : null}
      {canRender && !(filtered && total === 0) && report === "drives" ? (
        <DriveReportTable
          rows={driveRows}
          studentsHrefFor={(row) =>
            placementDriveStudentsHref({
              basePath,
              driveId: row.drive_id,
              companyId: row.company_id,
              pageSize,
            })
          }
        />
      ) : null}
      {canRender && !(filtered && total === 0) && report === "students" ? (
        <StudentJourneyTable rows={studentRows} onOpenOffers={setOfferDetail} />
      ) : null}

      {canRender ? (
        <PlacementTablePagination
          total={total}
          page={page}
          pageCount={pageCount}
          prevHref={pageHref(Math.max(1, page - 1))}
          nextHref={pageHref(page + 1)}
        />
      ) : null}

      {offerDetail ? (
        <OfferDetailModal row={offerDetail} onClose={() => setOfferDetail(null)} />
      ) : null}
    </div>
  );
}

/** Wide report tables scroll horizontally; keep drill-down actions reachable. */
const STICKY_ACTION_TH = `${PLACEMENT_TH_LAST} sticky right-0 bg-white pl-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.18)]`;
const STICKY_ACTION_TD = `${PLACEMENT_TD_LAST} sticky right-0 bg-white pl-3 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.18)]`;

const FILTER_FIELD = "flex min-w-0 flex-col gap-1 text-xs font-medium text-[var(--issm-muted)]";

const SEARCH_PLACEHOLDERS: Record<PlacementReportType, string> = {
  companies: "Company name",
  drives: "Drive, company, or job role",
  students: "Student name or register number",
};

function formValue(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function ReportFilterBar({
  query,
  filterOptions,
  clearHref,
  filtered,
  basePath,
}: {
  query: PlacementReportsPageQuery;
  filterOptions: PlacementReportFilterOptions;
  clearHref: string;
  filtered: boolean;
  basePath: string;
}) {
  const router = useRouter();
  const { report } = query;
  const [companyId, setCompanyId] = useState(query.companyId ?? "");
  const [driveId, setDriveId] = useState(query.driveId ?? "");
  const [dateError, setDateError] = useState<string | null>(null);

  const companyOptions = withSelectedFallback(
    filterOptions.companies.map((company) => ({ id: company.id, label: company.name })),
    query.companyId,
    "Selected company (unavailable)",
  );
  const driveOptions = withSelectedFallback(
    filterOptions.drives
      .filter((drive) => !companyId || drive.company_id === companyId)
      .map((drive) => ({ id: drive.id, label: `${drive.title} (${drive.code})` })),
    query.driveId && driveId === query.driveId ? query.driveId : null,
    "Selected drive (unavailable)",
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const dateFrom = formValue(form, "dateFrom") || null;
    const dateTo = formValue(form, "dateTo") || null;
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setDateError(PLACEMENT_REPORT_DATE_RANGE_ERROR);
      return;
    }
    setDateError(null);
    router.push(
      placementReportsHref({
        basePath,
        report,
        page: 1,
        pageSize: query.pageSize,
        filters: {
          search: formValue(form, "search"),
          companyStatus: (formValue(form, "companyStatus") || "ALL") as PlacementReportsPageFilters["companyStatus"],
          companyId: companyId || null,
          driveId: driveId || null,
          driveStatus: (formValue(form, "driveStatus") || "ALL") as PlacementReportsPageFilters["driveStatus"],
          offerStatus: (formValue(form, "offerStatus") || "ALL") as PlacementReportsPageFilters["offerStatus"],
          joiningStatus: (formValue(form, "joiningStatus") || "ALL") as PlacementReportsPageFilters["joiningStatus"],
          dateFrom,
          dateTo,
        },
      }),
    );
  }

  return (
    <form
      role="search"
      aria-label={`${PLACEMENT_REPORT_TYPE_LABELS[report]} report filters`}
      className="rounded-lg border border-[var(--issm-line)] bg-white p-4"
      onSubmit={submit}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,2fr)_repeat(auto-fit,minmax(160px,1fr))]">
        <label className={FILTER_FIELD}>
          Search
          <Input
            name="search"
            type="search"
            defaultValue={query.search}
            maxLength={PLACEMENT_REPORT_SEARCH_MAX_LENGTH}
            placeholder={SEARCH_PLACEHOLDERS[report]}
          />
        </label>

        {report === "companies" ? (
          <label className={FILTER_FIELD}>
            Company status
            <select name="companyStatus" defaultValue={query.companyStatus} className={PLACEMENT_FILTER_SELECT}>
              <option value="ALL">All statuses</option>
              {PLACEMENT_COMPANY_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {PLACEMENT_COMPANY_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {report !== "companies" ? (
          <label className={FILTER_FIELD}>
            Company
            <select
              name="companyId"
              value={companyId}
              onChange={(event) => {
                const next = event.target.value;
                setCompanyId(next);
                const drive = filterOptions.drives.find((item) => item.id === driveId);
                if (next && drive && drive.company_id !== next) setDriveId("");
              }}
              className={PLACEMENT_FILTER_SELECT}
            >
              <option value="">All companies</option>
              {companyOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {report === "students" ? (
          <label className={FILTER_FIELD}>
            Drive
            <select
              name="driveId"
              value={driveId}
              onChange={(event) => setDriveId(event.target.value)}
              className={PLACEMENT_FILTER_SELECT}
            >
              <option value="">All drives</option>
              {driveOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {report === "drives" ? (
          <label className={FILTER_FIELD}>
            Drive status
            <select name="driveStatus" defaultValue={query.driveStatus} className={PLACEMENT_FILTER_SELECT}>
              <option value="ALL">All statuses</option>
              {PLACEMENT_DRIVE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {PLACEMENT_DRIVE_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {report === "students" ? (
          <>
            <label className={FILTER_FIELD}>
              Offer status
              <select name="offerStatus" defaultValue={query.offerStatus} className={PLACEMENT_FILTER_SELECT}>
                <option value="ALL">All offer statuses</option>
                {PLACEMENT_OFFER_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {PLACEMENT_OFFER_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
            <label className={FILTER_FIELD}>
              Joining status
              <select name="joiningStatus" defaultValue={query.joiningStatus} className={PLACEMENT_FILTER_SELECT}>
                <option value="ALL">All joining statuses</option>
                {PLACEMENT_JOINING_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {PLACEMENT_JOINING_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}

        {report !== "students" ? (
          <>
            <label className={FILTER_FIELD}>
              Drive date from
              <Input
                name="dateFrom"
                type="date"
                defaultValue={query.dateFrom ?? ""}
                aria-invalid={Boolean(dateError || query.dateError)}
              />
            </label>
            <label className={FILTER_FIELD}>
              Drive date to
              <Input
                name="dateTo"
                type="date"
                defaultValue={query.dateTo ?? ""}
                aria-invalid={Boolean(dateError || query.dateError)}
              />
            </label>
          </>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--issm-muted)]">
          {report === "students"
            ? "Offer and joining filters match a row when any of its offers match; all offers stay visible."
            : "Drive date uses the drive start date, or the created date when no start date is set."}
        </p>
        <div className="flex items-center gap-2">
          {filtered ? (
            <Link
              href={clearHref}
              className="inline-flex h-9 items-center rounded-md px-3 text-sm font-medium text-[var(--issm-brand)] hover:underline"
            >
              Clear filters
            </Link>
          ) : null}
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </div>
      </div>
      {dateError ? (
        <p role="alert" className="mt-2 text-sm font-medium text-[var(--issm-danger)]">
          {dateError}
        </p>
      ) : null}
    </form>
  );
}

function withSelectedFallback(
  options: { id: string; label: string }[],
  selectedId: string | null,
  fallbackLabel: string,
) {
  if (!selectedId || options.some((option) => option.id === selectedId)) return options;
  return [{ id: selectedId, label: fallbackLabel }, ...options];
}

function FilteredEmptyState({ clearHref }: { clearHref: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>No results match the current filters.</CardTitle>
        <CardDescription>Adjust the filters or clear them to see the full report.</CardDescription>
      </CardHeader>
      <CardContent>
        <Link
          href={clearHref}
          className="inline-flex h-9 items-center rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm font-medium text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]"
        >
          Clear filters
        </Link>
      </CardContent>
    </Card>
  );
}

function CompanyReportTable({
  rows,
  drivesHrefFor,
}: {
  rows: PlacementCompanyReportRow[];
  drivesHrefFor: (companyId: string) => string;
}) {
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No companies available for this report.</CardTitle>
          <CardDescription>Company-wise outcomes will appear once companies exist.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Company-wise report</CardTitle>
        <CardDescription>
          Unique student counts across a company&apos;s drives; offer and joining columns are row
          counts.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <PlacementTable minWidth={1220}>
          <thead>
            <tr className={PLACEMENT_TR_HEAD}>
              <th className={PLACEMENT_TH}>Company</th>
              <th className={PLACEMENT_TH}>Status</th>
              <NumericHead>Drives</NumericHead>
              <NumericHead>Eligible</NumericHead>
              <NumericHead>Registered</NumericHead>
              <NumericHead>Present</NumericHead>
              <NumericHead>Final Selected</NumericHead>
              <NumericHead>Offers Issued</NumericHead>
              <NumericHead>Accepted</NumericHead>
              <NumericHead>Awaiting</NumericHead>
              <NumericHead>Joined</NumericHead>
              <NumericHead>Not Joined</NumericHead>
              <th className={STICKY_ACTION_TH}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.company_id} className={PLACEMENT_TR_BODY}>
                <td className={PLACEMENT_TD}>
                  <p className="font-medium text-[var(--issm-navy)]">{row.company_name}</p>
                </td>
                <td className={PLACEMENT_TD}>
                  <PlacementStatusBadge
                    label={PLACEMENT_COMPANY_STATUS_LABELS[row.company_status]}
                    tone={companyTone(row.company_status)}
                  />
                </td>
                <NumericCell value={row.drive_count} />
                <NumericCell value={row.eligible_students} />
                <NumericCell value={row.registered_students} />
                <NumericCell value={row.present_students} />
                <NumericCell value={row.final_selected_students} />
                <NumericCell value={row.offers_issued} />
                <NumericCell value={row.offers_accepted} />
                <NumericCell value={row.awaiting_joining} />
                <NumericCell value={row.joined} />
                <NumericCell value={row.not_joined} />
                <td className={STICKY_ACTION_TD}>
                  <RowActionLink
                    href={drivesHrefFor(row.company_id)}
                    label="View Drives"
                    srContext={row.company_name}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </PlacementTable>
      </CardContent>
    </Card>
  );
}

function RowActionLink({ href, label, srContext }: { href: string; label: string; srContext: string }) {
  return (
    <Button asChild size="sm" variant="outline" className={PLACEMENT_ROW_ACTION}>
      <Link href={href}>
        {label}
        <span className="sr-only"> for {srContext}</span>
      </Link>
    </Button>
  );
}

function DriveReportTable({
  rows,
  studentsHrefFor,
}: {
  rows: PlacementDriveReportRow[];
  studentsHrefFor: (row: PlacementDriveReportRow) => string;
}) {
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No placement drives available.</CardTitle>
          <CardDescription>Drive-wise outcomes will appear once drives exist.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Drive-wise report</CardTitle>
        <CardDescription>
          Student participation counts are unique within each drive; offers and joining are row
          counts.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <PlacementTable minWidth={1400}>
          <thead>
            <tr className={PLACEMENT_TR_HEAD}>
              <th className={PLACEMENT_TH}>Drive</th>
              <th className={PLACEMENT_TH}>Company</th>
              <th className={PLACEMENT_TH}>Job Role</th>
              <th className={PLACEMENT_TH}>Location</th>
              <th className={PLACEMENT_TH}>Status</th>
              <NumericHead>Eligible</NumericHead>
              <NumericHead>Registered</NumericHead>
              <NumericHead>Present</NumericHead>
              <NumericHead>Final Selected</NumericHead>
              <NumericHead>Offers Issued</NumericHead>
              <NumericHead>Accepted</NumericHead>
              <NumericHead>Awaiting</NumericHead>
              <NumericHead>Joined</NumericHead>
              <NumericHead>Not Joined</NumericHead>
              <th className={STICKY_ACTION_TH}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.drive_id} className={PLACEMENT_TR_BODY}>
                <td className={PLACEMENT_TD}>
                  <p className="font-medium text-[var(--issm-navy)]">{row.drive_title}</p>
                  <p className="text-xs text-[var(--issm-muted)]">{row.drive_code}</p>
                </td>
                <td className={PLACEMENT_TD}>{row.company_name}</td>
                <td className={PLACEMENT_TD}>{row.job_role || "—"}</td>
                <td className={PLACEMENT_TD}>{row.location || "—"}</td>
                <td className={PLACEMENT_TD}>
                  <PlacementDriveStatusBadge status={row.drive_status} />
                </td>
                <NumericCell value={row.eligible_students} />
                <NumericCell value={row.registered_students} />
                <NumericCell value={row.present_students} />
                <NumericCell value={row.final_selected_students} />
                <NumericCell value={row.offers_issued} />
                <NumericCell value={row.offers_accepted} />
                <NumericCell value={row.awaiting_joining} />
                <NumericCell value={row.joined} />
                <NumericCell value={row.not_joined} />
                <td className={STICKY_ACTION_TD}>
                  <RowActionLink
                    href={studentsHrefFor(row)}
                    label="View Students"
                    srContext={row.drive_title}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </PlacementTable>
      </CardContent>
    </Card>
  );
}

function StudentJourneyTable({
  rows,
  onOpenOffers,
}: {
  rows: PlacementStudentJourneyRow[];
  onOpenOffers: (row: PlacementStudentJourneyRow) => void;
}) {
  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No student placement journeys found.</CardTitle>
          <CardDescription>
            Each row is one student in one drive.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Student Journey report</CardTitle>
        <CardDescription>
          One row per student × drive. Multiple offers remain separate — open Offers for detail.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <PlacementTable minWidth={1400}>
          <thead>
            <tr className={PLACEMENT_TR_HEAD}>
              <th className={PLACEMENT_TH}>Student</th>
              <th className={PLACEMENT_TH}>Register Number</th>
              <th className={PLACEMENT_TH}>Drive</th>
              <th className={PLACEMENT_TH}>Company</th>
              <th className={PLACEMENT_TH}>Eligibility</th>
              <th className={PLACEMENT_TH}>Registration</th>
              <th className={PLACEMENT_TH}>Attendance</th>
              <th className={PLACEMENT_TH}>Assessment</th>
              <th className={PLACEMENT_TH}>Selection</th>
              <th className={PLACEMENT_TH}>Final Selection</th>
              <th className={PLACEMENT_TH}>Offers</th>
              <th className={PLACEMENT_TH_LAST}>Joining</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.student_id}-${row.drive_id}`} className={PLACEMENT_TR_BODY}>
                <td className={PLACEMENT_TD}>
                  <p className="font-medium text-[var(--issm-navy)]">{row.full_name}</p>
                </td>
                <td className={PLACEMENT_TD}>{row.register_number}</td>
                <td className={PLACEMENT_TD}>
                  <p className="font-medium text-[var(--issm-navy)]">{row.drive_title}</p>
                  <p className="text-xs text-[var(--issm-muted)]">{row.drive_code}</p>
                </td>
                <td className={PLACEMENT_TD}>{row.company_name}</td>
                <td className={PLACEMENT_TD}>
                  <EligibilityBadge value={row.eligibility} />
                </td>
                <td className={PLACEMENT_TD}>
                  {row.registration === "NONE" ? (
                    <PlacementStatusBadge label="None" tone="neutral" />
                  ) : (
                    <PlacementRegistrationStatusBadge status={row.registration} />
                  )}
                </td>
                <td className={PLACEMENT_TD}>
                  {row.attendance === "NONE" ? (
                    <PlacementAttendanceStatusBadge status={null} />
                  ) : (
                    <PlacementAttendanceStatusBadge status={row.attendance} />
                  )}
                </td>
                <td className={PLACEMENT_TD}>
                  {row.assessment === "NO_ASSESSMENT" ? (
                    <PlacementStatusBadge label="No assessment" tone="neutral" />
                  ) : (
                    <PlacementAssessmentOutcomeBadge outcome={row.assessment} />
                  )}
                </td>
                <td className={PLACEMENT_TD}>
                  {row.selection_summary ? (
                    <PlacementSelectionDecisionBadge decision={row.selection_summary} />
                  ) : (
                    <PlacementStatusBadge label="None" tone="neutral" />
                  )}
                </td>
                <td className={PLACEMENT_TD}>
                  {row.final_selection === "NONE" ? (
                    <PlacementStatusBadge label="None" tone="neutral" />
                  ) : (
                    <PlacementFinalSelectionResultBadge status={row.final_selection} />
                  )}
                </td>
                <td className={PLACEMENT_TD}>
                  {row.offer_count === 0 ? (
                    <span className="text-sm text-[var(--issm-muted)]">0 offers</span>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 px-2.5 text-xs font-semibold"
                      onClick={() => onOpenOffers(row)}
                    >
                      {row.offer_count} offer{row.offer_count === 1 ? "" : "s"}
                    </Button>
                  )}
                </td>
                <td className={PLACEMENT_TD_LAST}>
                  <JoiningSummary offers={row.offers} />
                </td>
              </tr>
            ))}
          </tbody>
        </PlacementTable>
      </CardContent>
    </Card>
  );
}

function EligibilityBadge({ value }: { value: PlacementStudentJourneyRow["eligibility"] }) {
  if (value === "ELIGIBLE") return <PlacementStatusBadge label="Eligible" tone="success" />;
  if (value === "NOT_ELIGIBLE") return <PlacementStatusBadge label="Not eligible" tone="danger" />;
  return <PlacementStatusBadge label="None" tone="neutral" />;
}

function JoiningSummary({ offers }: { offers: PlacementJourneyOfferSummary[] }) {
  const statuses = offers
    .map((offer) => offer.joining?.status)
    .filter((status): status is NonNullable<typeof status> => Boolean(status));
  if (statuses.length === 0) {
    return <PlacementStatusBadge label="None" tone="neutral" />;
  }
  if (statuses.length === 1) {
    return <PlacementJoiningStatusBadge status={statuses[0]!} />;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {statuses.map((status, index) => (
        <PlacementJoiningStatusBadge key={`${status}-${index}`} status={status} />
      ))}
    </div>
  );
}

function OfferDetailModal({
  row,
  onClose,
}: {
  row: PlacementStudentJourneyRow;
  onClose: () => void;
}) {
  return (
    <PlacementModal
      title={`Offers · ${row.full_name}`}
      description={`${row.drive_title} · ${row.company_name}. Multiple offers are preserved without selecting a winner.`}
      size="lg"
      onClose={onClose}
    >
      <div className="space-y-3 px-5 py-4">
        {row.offers.map((offer, index) => (
          <div
            key={offer.offer_id}
            className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] px-4 py-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[var(--issm-navy)]">Offer {index + 1}</p>
              <PlacementOfferStatusBadge status={offer.status} />
            </div>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[var(--issm-muted)]">Offer date</dt>
                <dd className="font-medium text-[var(--issm-navy)]">{offer.offer_date ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-[var(--issm-muted)]">Expected joining</dt>
                <dd className="font-medium text-[var(--issm-navy)]">
                  {offer.expected_joining_date ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--issm-muted)]">Joining status</dt>
                <dd className="mt-1">
                  {offer.joining ? (
                    <PlacementJoiningStatusBadge status={offer.joining.status} />
                  ) : (
                    <PlacementStatusBadge label="None" tone="neutral" />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--issm-muted)]">Actual / finalized</dt>
                <dd className="font-medium text-[var(--issm-navy)]">
                  {offer.joining?.status === "JOINED"
                    ? (offer.joining.actual_joining_date ?? "—")
                    : offer.joining?.status === "NOT_JOINED"
                      ? (offer.joining.finalized_at ?? "—")
                      : "—"}
                </dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    </PlacementModal>
  );
}
