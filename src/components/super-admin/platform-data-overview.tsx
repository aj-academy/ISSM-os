import Link from "next/link";
import { MetricCard } from "@/components/dashboard/metric-card";
import { SectionHeader } from "@/components/dashboard/section-header";
import type { PlatformDataOverviewDto } from "@/server/services/global-admin/platform-data";

export function PlatformDataOverview({
  overview,
  campusName,
}: {
  overview: PlatformDataOverviewDto;
  campusName?: string | null;
}) {
  const { admissions, academics, placements } = overview;
  const campusScope = campusName?.trim() || "Selected campus";
  const sharedScope = "Institution-wide";

  return (
    <div className="space-y-5">
      <section className="space-y-2.5" aria-label="Admissions data">
        <SectionHeader
          title="Admissions"
          description="Leads are institution-wide. Applications, confirmations, and handovers follow the selected campus."
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Total leads" value={admissions.leads} scope={sharedScope} />
          <MetricCard compact label="Total applications" value={admissions.applications} scope={campusScope} />
          <MetricCard compact label="Confirmed admissions" value={admissions.confirmed} scope={campusScope} />
          <MetricCard compact label="Completed handovers" value={admissions.enrolled} scope={campusScope} />
        </div>
        <Link
          href="/super-admin/data/admissions"
          className="inline-block text-sm font-medium text-primary hover:underline"
        >
          View Admissions data
        </Link>
      </section>

      <section className="space-y-2.5" aria-label="Academics data">
        <SectionHeader
          title="Academics"
          description="Students, faculty, batches, sections, enrolments, attendance, and assessments follow the selected campus. Programmes and other shared masters are institution-wide."
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Students" value={academics.students} scope={campusScope} />
          <MetricCard compact label="Faculty" value={academics.faculty} scope={campusScope} />
          <MetricCard compact label="Programmes" value={academics.programmes} scope={sharedScope} />
          <MetricCard compact label="Active enrolments" value={academics.enrolments} scope={campusScope} />
        </div>
        <Link
          href="/super-admin/data/academics"
          className="inline-block text-sm font-medium text-primary hover:underline"
        >
          View Academics data
        </Link>
      </section>

      <section className="space-y-2.5" aria-label="Placements data">
        <SectionHeader
          title="Placements"
          description="Companies and drives are institution-wide. Registrations and offers follow the selected campus."
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Companies" value={placements.companies} scope={sharedScope} />
          <MetricCard compact label="Drives" value={placements.drives} scope={sharedScope} />
          <MetricCard compact label="Registrations" value={placements.registrations} scope={campusScope} />
          <MetricCard compact label="Offers" value={placements.offers} scope={campusScope} />
        </div>
        <Link
          href="/super-admin/data/placements"
          className="inline-block text-sm font-medium text-primary hover:underline"
        >
          View Placements data
        </Link>
      </section>
    </div>
  );
}
