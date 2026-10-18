import Link from "next/link";
import { DashboardMetricBars } from "@/components/dashboard/dashboard-metric-bars";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { formatStorageBytes } from "@/lib/super-admin/format-storage-bytes";
import { prominentCampusName } from "@/lib/campus/view-context";
import { GSA_KPI_DEFINITIONS } from "@/lib/super-admin/kpi-definitions";
import { moduleAccessLabel } from "@/lib/super-admin/role-labels";
import type { GlobalSuperAdminDashboardDto } from "@/server/services/global-admin/dashboard";
import type { PlatformDataOverviewDto } from "@/server/services/global-admin/platform-data";
import type { PlatformStorageOverviewDto } from "@/server/services/global-admin/platform-storage";

function formatWhen(iso: string) {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function SuperAdminDashboardView({
  data,
  platformData,
  storageOverview,
  platformDataError,
  storageError,
}: {
  data: GlobalSuperAdminDashboardDto;
  platformData?: PlatformDataOverviewDto | null;
  storageOverview?: PlatformStorageOverviewDto | null;
  platformDataError?: string;
  storageError?: string;
}) {
  const { kpis, moduleAdminByModule, attention, recentActivity } = data;
  const campusScope = data.operationalCampus
    ? prominentCampusName(data.operationalCampus) ?? data.operationalCampus.name
    : "All campuses";
  const sharedScope = "All campuses";

  return (
    <div className="space-y-5">
      <section className="space-y-2.5" aria-label="Key metrics">
        <SectionHeader
          title="Overview"
          description={
            data.operationalCampus
              ? `People and module access for ${campusScope}.`
              : "People and module access for all campuses."
          }
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard compact label="Total users" value={kpis.totalUsers} href="/super-admin/users" scope={campusScope} />
          <MetricCard compact label="Active users" value={kpis.activeUsers} href="/super-admin/users" scope={campusScope} />
          <MetricCard
            compact
            label="Inactive users"
            value={kpis.inactiveUsers}
            href="/super-admin/users"
            scope={campusScope}
          />
          <MetricCard
            compact
            label="Module admins"
            value={kpis.moduleAdmins}
            href="/super-admin/users?category=module-admins"
            scope={campusScope}
          />
        </div>
        <p className="sr-only">
          {GSA_KPI_DEFINITIONS.totalUsers} {GSA_KPI_DEFINITIONS.activeUsers}
        </p>
      </section>

      <section className="space-y-2.5" aria-label="Module access metrics">
        <SectionHeader title="Module access" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <MetricCard
            compact
            label="Academics access"
            value={kpis.academicsAccess}
            href="/super-admin/users?category=all"
            scope={campusScope}
          />
          <MetricCard
            compact
            label="Admissions access"
            value={kpis.admissionsAccess}
            href="/super-admin/users?category=all"
            scope={campusScope}
          />
          <MetricCard
            compact
            label="Placements access"
            value={kpis.placementsAccess}
            href="/super-admin/users?category=all"
            scope={campusScope}
          />
        </div>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <DashboardMetricBars
          title="User status overview"
          items={[
            { label: "Active", value: kpis.activeUsers, href: "/super-admin/users" },
            { label: "Inactive / Suspended", value: kpis.inactiveUsers, href: "/super-admin/users" },
          ]}
        />
        <DashboardMetricBars
          title="Module access overview"
          items={[
            {
              label: "Academics",
              value: kpis.academicsAccess,
              href: "/super-admin/users?category=all",
            },
            {
              label: "Admissions",
              value: kpis.admissionsAccess,
              href: "/super-admin/users?category=all",
            },
            {
              label: "Placements",
              value: kpis.placementsAccess,
              href: "/super-admin/users?category=all",
            },
          ]}
        />
      </section>

      <section className="space-y-2.5">
        <SectionHeader
          title="Module Admin distribution"
          description="Active Module Admin assignments by product module."
        />
        <div className="grid gap-3 sm:grid-cols-3">
          {(["ACADEMICS", "ADMISSIONS", "PLACEMENTS"] as const).map((osModule) => (
            <MetricCard
              key={osModule}
              compact
              label={moduleAccessLabel(osModule)}
              value={moduleAdminByModule[osModule]}
              href="/super-admin/users?category=module-admins"
            />
          ))}
        </div>
      </section>

      <section className="space-y-2.5 rounded-md border border-[var(--issm-line)] bg-white p-3">
        <SectionHeader
          title="Needs attention"
          description="Governance conditions that may need follow-up."
        />
        {attention.length === 0 ? (
          <p className="text-sm text-muted-foreground">No attention items right now.</p>
        ) : (
          <ul className="space-y-2">
            {attention.map((item) => (
              <li
                key={item.id}
                className="rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
              >
                <Link
                  href={item.href}
                  className="font-semibold text-[var(--issm-brand-dark)] hover:underline"
                >
                  {item.title}
                </Link>
                <p className="text-muted-foreground">{item.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {platformDataError ? (
        <p className="text-sm text-destructive">{platformDataError}</p>
      ) : platformData ? (
        <section className="space-y-2.5" aria-label="Platform data">
          <SectionHeader
            title="Platform data"
            description="Campus figures follow the selector. All-campuses figures stay shared."
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <MetricCard
              compact
              label="Admissions leads"
              value={platformData.admissions.leads}
              href="/super-admin/data/admissions"
              scope={sharedScope}
            />
            <MetricCard
              compact
              label="Active students"
              value={platformData.academics.students}
              href="/super-admin/data/academics"
              scope={campusScope}
            />
            <MetricCard
              compact
              label="Placement drives"
              value={platformData.placements.drives}
              href="/super-admin/data/placements"
              scope={sharedScope}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <QuickAction href="/super-admin/data" label="View Data" variant="outline" />
            <QuickAction href="/super-admin/data/admissions" label="Admissions" variant="outline" />
            <QuickAction href="/super-admin/data/academics" label="Academics" variant="outline" />
            <QuickAction href="/super-admin/data/placements" label="Placements" variant="outline" />
          </div>
        </section>
      ) : null}

      {storageError ? (
        <p className="text-sm text-destructive">{storageError}</p>
      ) : storageOverview ? (
        <section className="space-y-2.5" aria-label="Storage usage">
          <SectionHeader title="File storage" description="Object storage from document metadata." />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <MetricCard
              compact
              label="Total file storage"
              value={formatStorageBytes(storageOverview.totals.fileStorageBytes)}
              href="/super-admin/storage"
              scope={sharedScope}
            />
            <MetricCard
              compact
              label="Total files"
              value={storageOverview.totals.fileCount}
              href="/super-admin/storage"
              scope={sharedScope}
            />
          </div>
        </section>
      ) : null}

      <section className="space-y-2.5">
        <SectionHeader title="Quick actions" />
        <div className="flex flex-wrap gap-2">
          <QuickAction href="/super-admin/users" label="Manage Users" />
          <QuickAction href="/super-admin/users?category=module-admins" label="Module Admins" variant="outline" />
          <QuickAction href="/super-admin/data" label="Data View" variant="outline" />
          <QuickAction href="/super-admin/storage" label="Storage" variant="outline" />
          <QuickAction href="/super-admin/audit" label="View Audit" variant="outline" />
        </div>
      </section>

      <section className="space-y-2.5 rounded-md border border-[var(--issm-line)] bg-white p-3">
        <SectionHeader
          title="Recent platform activity"
          description="Latest access and status governance events."
        />
        {data.recentActivityError ? (
          <p className="text-sm text-destructive">{data.recentActivityError}</p>
        ) : recentActivity.length === 0 ? (
          <p className="text-sm text-muted-foreground">No recent platform governance activity.</p>
        ) : (
          <ul className="space-y-3">
            {recentActivity.map((item) => (
              <li
                key={item.id}
                className="border-b border-[var(--issm-line)]/70 pb-3 text-sm last:border-0 last:pb-0"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium text-[var(--issm-ink)]">{item.summary}</p>
                  <p className="text-xs text-muted-foreground">{formatWhen(item.at)}</p>
                </div>
                <p className="text-muted-foreground">
                  {item.actionLabel}
                  {item.actorName ? ` · by ${item.actorName}` : ""}
                  {` · ${item.area}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
