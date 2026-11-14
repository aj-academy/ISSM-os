"use client";

import { useMemo } from "react";
import Link from "next/link";
import { PlacementCompanyEmailButton } from "@/components/placement/placement-company-email-button";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import { PlacementSummaryStats } from "@/components/placement/placement-ui";
import { PLACEMENT_TD } from "@/components/placement/placement-table";
import type { PlacementCompanyReportRow } from "@/lib/placement/reports-types";
import type { PlacementCompany, PlacementDrive } from "@/types/placement";

function text(value: string | null | undefined) {
  return value && value.trim().length > 0 ? value : "—";
}

export function CompanyProfile({
  company,
  drives,
  drivesBasePath,
  report,
}: {
  company: PlacementCompany;
  drives: PlacementDrive[];
  drivesBasePath: string;
  report: PlacementCompanyReportRow | null;
}) {
  const upcoming = drives.filter((drive) => drive.status !== "COMPLETED" && drive.status !== "CANCELLED");
  const past = drives.filter((drive) => drive.status === "COMPLETED" || drive.status === "CANCELLED");

  return (
    <div className="space-y-6">
      <section className="grid gap-4 rounded-md border border-[var(--issm-line)] bg-white p-4 sm:grid-cols-2">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="text-xl font-semibold text-[var(--issm-navy)]">{company.company_name}</h2>
            <PlacementCompanyEmailButton
              employerId={company.id}
              companyName={company.company_name}
              suggestedTo={company.contact_person_email}
            />
          </div>
          <dl className="mt-3 space-y-1 text-sm">
            <div>
              <dt className="text-[var(--issm-muted)]">Company ID</dt>
              <dd className="font-medium">{text(company.company_code)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Industry</dt>
              <dd>{text(company.industry)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Website</dt>
              <dd>{text(company.website)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Company address</dt>
              <dd className="whitespace-pre-wrap">{text(company.company_address)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Status</dt>
              <dd>{company.status === "ACTIVE" ? "Active" : "Inactive"}</dd>
            </div>
          </dl>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">HR / Contact</h2>
          <dl className="mt-2 space-y-1 text-sm">
            <div>
              <dt className="text-[var(--issm-muted)]">HR / Contact person name</dt>
              <dd>{text(company.contact_person_name)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Role</dt>
              <dd>{text(company.contact_person_role)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Email</dt>
              <dd>{text(company.contact_person_email)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Contact phone number</dt>
              <dd>{text(company.contact_person_mobile)}</dd>
            </div>
          </dl>
        </div>
        <div className="sm:col-span-2">
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Internal notes</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{text(company.internal_notes)}</p>
        </div>
      </section>

      {report ? (
        <PlacementSummaryStats
          items={[
            { label: "Participated", value: report.registered_students },
            { label: "Selected", value: report.final_selected_students },
            { label: "Offers", value: report.offers_issued },
            { label: "Accepted", value: report.offers_accepted },
            { label: "Joined", value: report.joined },
          ]}
        />
      ) : null}

      <DriveList
        title="Current requirements"
        rows={upcoming}
        drivesBasePath={drivesBasePath}
        tableId="placement-company-current-drives"
      />
      <DriveList
        title="Past drives"
        rows={past}
        drivesBasePath={drivesBasePath}
        tableId="placement-company-past-drives"
      />
    </div>
  );
}

function DriveList({
  title,
  rows,
  drivesBasePath,
  tableId,
}: {
  title: string;
  rows: PlacementDrive[];
  drivesBasePath: string;
  tableId: string;
}) {
  const columns = useMemo<IssmDataTableColumn<PlacementDrive>[]>(
    () => [
      {
        key: "job_role",
        label: "Role",
        getValue: (drive) => drive.job_role || drive.title,
      },
      {
        key: "job_location",
        label: "Location",
        getValue: (drive) => drive.job_location ?? "",
      },
      { key: "status", label: "Status", getValue: (drive) => drive.status },
    ],
    [],
  );

  return (
    <section className="issm-placements-directory space-y-2">
      <h2 className="text-base font-semibold text-[var(--issm-navy)]">{title}</h2>
      <IssmDataTable
        tableId={tableId}
        rows={rows}
        columns={columns}
        getRowKey={(drive) => drive.id}
        emptyMessage="None"
        tableClassName="min-w-[720px]"
        renderRow={(drive) => (
          <>
            <td className={PLACEMENT_TD}>
              <Link
                href={`${drivesBasePath}/${drive.id}`}
                className="font-medium text-[var(--issm-navy)] underline-offset-4 hover:underline"
              >
                {drive.job_role || drive.title}
              </Link>
            </td>
            <td className={PLACEMENT_TD}>{drive.job_location}</td>
            <td className={PLACEMENT_TD}>
              <PlacementDriveStatusBadge status={drive.status} />
            </td>
          </>
        )}
      />
    </section>
  );
}
