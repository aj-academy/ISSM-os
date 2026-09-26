"use client";

import Link from "next/link";
import { useState } from "react";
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
import {
  PLACEMENT_REPORT_TYPE_LABELS,
  type PlacementReportType,
  placementReportsHref,
} from "@/lib/placement/reports-page-query";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementJourneyOfferSummary,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import {
  PLACEMENT_COMPANY_STATUS_LABELS,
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
  report,
  page,
  pageSize,
  total,
  companyRows,
  driveRows,
  studentRows,
  configured,
  loadError,
  basePath,
}: {
  report: PlacementReportType;
  page: number;
  pageSize: number;
  total: number;
  companyRows: PlacementCompanyReportRow[];
  driveRows: PlacementDriveReportRow[];
  studentRows: PlacementStudentJourneyRow[];
  configured: boolean;
  loadError?: string;
  basePath: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const [offerDetail, setOfferDetail] = useState<PlacementStudentJourneyRow | null>(null);

  function hrefFor(next: { report?: PlacementReportType; page?: number }) {
    return placementReportsHref({
      basePath,
      report: next.report ?? report,
      page: next.page ?? page,
      pageSize,
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--issm-navy)]">Placement Reports</h2>
        <p className="mt-1 text-sm text-[var(--issm-muted)]">
          Review company, drive, and student placement outcomes.
        </p>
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
              href={hrefFor({ report: key, page: 1 })}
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

      {configured && loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load report</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {configured && !loadError && report === "companies" ? (
        <CompanyReportTable rows={companyRows} />
      ) : null}
      {configured && !loadError && report === "drives" ? (
        <DriveReportTable rows={driveRows} />
      ) : null}
      {configured && !loadError && report === "students" ? (
        <StudentJourneyTable rows={studentRows} onOpenOffers={setOfferDetail} />
      ) : null}

      {configured && !loadError ? (
        <PlacementTablePagination
          total={total}
          page={page}
          pageCount={pageCount}
          prevHref={hrefFor({ page: Math.max(1, page - 1) })}
          nextHref={hrefFor({ page: page + 1 })}
        />
      ) : null}

      {offerDetail ? (
        <OfferDetailModal row={offerDetail} onClose={() => setOfferDetail(null)} />
      ) : null}
    </div>
  );
}

function CompanyReportTable({ rows }: { rows: PlacementCompanyReportRow[] }) {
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
        <PlacementTable minWidth={1100}>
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
              <th className={`${PLACEMENT_TH_LAST} text-right`}>Not Joined</th>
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
                <td className={`${PLACEMENT_TD_LAST} text-right tabular-nums`}>{row.not_joined}</td>
              </tr>
            ))}
          </tbody>
        </PlacementTable>
      </CardContent>
    </Card>
  );
}

function DriveReportTable({ rows }: { rows: PlacementDriveReportRow[] }) {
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
        <PlacementTable minWidth={1280}>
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
              <th className={`${PLACEMENT_TH_LAST} text-right`}>Not Joined</th>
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
                <td className={`${PLACEMENT_TD_LAST} text-right tabular-nums`}>{row.not_joined}</td>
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
            Student × drive journeys appear as students participate in Placement drives.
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
