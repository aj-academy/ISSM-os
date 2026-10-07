import Link from "next/link";
import { MetricCard } from "@/components/dashboard/metric-card";
import { SectionHeader } from "@/components/dashboard/section-header";
import type { PlatformDataOverviewDto } from "@/server/services/global-admin/platform-data";

export function PlatformDataOverview({ overview }: { overview: PlatformDataOverviewDto }) {
  const { admissions, academics, placements } = overview;

  return (
    <div className="space-y-5">
      <section className="space-y-2.5" aria-label="Admissions data">
        <SectionHeader
          title="Admissions"
          description="Lead and application records across the institution."
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Total leads" value={admissions.leads} />
          <MetricCard compact label="Total applications" value={admissions.applications} />
          <MetricCard compact label="Confirmed admissions" value={admissions.confirmed} />
          <MetricCard compact label="Enrolled students" value={admissions.enrolled} />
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
          description="Students, faculty, and active programme enrolments."
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Students" value={academics.students} />
          <MetricCard compact label="Faculty" value={academics.faculty} />
          <MetricCard compact label="Programmes" value={academics.programmes} />
          <MetricCard compact label="Active enrolments" value={academics.enrolments} />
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
          description="Companies, drives, registrations, and offers."
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Companies" value={placements.companies} />
          <MetricCard compact label="Drives" value={placements.drives} />
          <MetricCard compact label="Registrations" value={placements.registrations} />
          <MetricCard compact label="Offers" value={placements.offers} />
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
