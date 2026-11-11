import Link from "next/link";
import { PlacementCompanyEmailButton } from "@/components/placement/placement-company-email-button";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import { PlacementSummaryStats } from "@/components/placement/placement-ui";
import {
  PlacementTable,
  PLACEMENT_TD,
  PLACEMENT_TH,
  PLACEMENT_TR_BODY,
  PLACEMENT_TR_HEAD,
} from "@/components/placement/placement-table";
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
              <dt className="text-[var(--issm-muted)]">Industry</dt>
              <dd>{text(company.industry)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Website</dt>
              <dd>{text(company.website)}</dd>
            </div>
            <div>
              <dt className="text-[var(--issm-muted)]">Status</dt>
              <dd>{company.status === "ACTIVE" ? "Active" : "Inactive"}</dd>
            </div>
          </dl>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Contact</h2>
          <dl className="mt-2 space-y-1 text-sm">
            <div>
              <dt className="text-[var(--issm-muted)]">Contact person</dt>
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
              <dt className="text-[var(--issm-muted)]">Mobile</dt>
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

      <DriveList title="Current requirements" rows={upcoming} drivesBasePath={drivesBasePath} />
      <DriveList title="Past drives" rows={past} drivesBasePath={drivesBasePath} />
    </div>
  );
}

function DriveList({
  title,
  rows,
  drivesBasePath,
}: {
  title: string;
  rows: PlacementDrive[];
  drivesBasePath: string;
}) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-[var(--issm-navy)]">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">None</p>
      ) : (
        <PlacementTable minWidth={720}>
          <thead>
            <tr className={PLACEMENT_TR_HEAD}>
              <th className={PLACEMENT_TH}>Role</th>
              <th className={PLACEMENT_TH}>Location</th>
              <th className={PLACEMENT_TH}>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((drive) => (
              <tr key={drive.id} className={PLACEMENT_TR_BODY}>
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
              </tr>
            ))}
          </tbody>
        </PlacementTable>
      )}
    </section>
  );
}
