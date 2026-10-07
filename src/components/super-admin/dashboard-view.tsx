import Link from "next/link";
import { HorizontalBarList, KpiCard } from "@/components/super-admin/dashboard-charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GSA_KPI_DEFINITIONS } from "@/lib/super-admin/kpi-definitions";
import { moduleAccessLabel } from "@/lib/super-admin/role-labels";
import type { GlobalSuperAdminDashboardDto } from "@/server/services/global-admin/dashboard";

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

export function SuperAdminDashboardView({ data }: { data: GlobalSuperAdminDashboardDto }) {
  const { kpis, moduleAdminByModule, attention, recentActivity } = data;

  return (
    <div className="space-y-6">
      <section aria-label="Key metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total users" value={kpis.totalUsers} definition={GSA_KPI_DEFINITIONS.totalUsers} />
        <KpiCard label="Active users" value={kpis.activeUsers} definition={GSA_KPI_DEFINITIONS.activeUsers} />
        <KpiCard
          label="Inactive users"
          value={kpis.inactiveUsers}
          definition={GSA_KPI_DEFINITIONS.inactiveUsers}
        />
        <KpiCard
          label="Module admins"
          value={kpis.moduleAdmins}
          definition={GSA_KPI_DEFINITIONS.moduleAdmins}
        />
      </section>

      <section aria-label="Module access metrics" className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="Academics access"
          value={kpis.academicsAccess}
          definition={GSA_KPI_DEFINITIONS.academicsAccess}
        />
        <KpiCard
          label="Admissions access"
          value={kpis.admissionsAccess}
          definition={GSA_KPI_DEFINITIONS.admissionsAccess}
        />
        <KpiCard
          label="Placements access"
          value={kpis.placementsAccess}
          definition={GSA_KPI_DEFINITIONS.placementsAccess}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>User status overview</CardTitle>
            <CardDescription>Active vs inactive accounts in this institution.</CardDescription>
          </CardHeader>
          <CardContent>
            <HorizontalBarList
              items={[
                { label: "Active", value: kpis.activeUsers, tone: "success" },
                { label: "Inactive / Suspended", value: kpis.inactiveUsers, tone: "warning" },
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Module access overview</CardTitle>
            <CardDescription>Distinct users with active module entry grants.</CardDescription>
          </CardHeader>
          <CardContent>
            <HorizontalBarList
              items={[
                { label: "Academics", value: kpis.academicsAccess, tone: "brand" },
                { label: "Admissions", value: kpis.admissionsAccess, tone: "navy" },
                { label: "Placements", value: kpis.placementsAccess, tone: "success" },
              ]}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Module Admin distribution</CardTitle>
          <CardDescription>Active Module Admin assignments by product module.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {(["ACADEMICS", "ADMISSIONS", "PLACEMENTS"] as const).map((osModule) => (
            <div key={osModule} className="rounded-md border border-border px-3 py-3">
              <p className="text-sm text-muted-foreground">{moduleAccessLabel(osModule)}</p>
              <p className="text-xl font-bold tabular-nums">{moduleAdminByModule[osModule]}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Needs attention</CardTitle>
          <CardDescription>Governance conditions that may need follow-up.</CardDescription>
        </CardHeader>
        <CardContent>
          {attention.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attention items right now.</p>
          ) : (
            <ul className="space-y-2">
              {attention.map((item) => (
                <li key={item.id} className="rounded-md border border-border px-3 py-2 text-sm">
                  <Link href={item.href} className="font-semibold text-[var(--issm-brand-dark)] hover:underline">
                    {item.title}
                  </Link>
                  <p className="text-muted-foreground">{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quick actions</CardTitle>
          <CardDescription>Jump into platform administration workflows.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { href: "/super-admin/users", label: "Manage Users" },
            { href: "/super-admin/module-access", label: "Manage Module Access" },
            { href: "/super-admin/admins", label: "Manage Module Admins" },
            { href: "/super-admin/audit", label: "View Audit Activity" },
          ].map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md border border-border px-3 py-3 text-sm font-semibold hover:bg-secondary"
            >
              {link.label}
            </Link>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent platform activity</CardTitle>
          <CardDescription>Latest access and status governance events.</CardDescription>
        </CardHeader>
        <CardContent>
          {recentActivity.length === 0 ? (
            <p className="text-sm text-muted-foreground">No recent platform governance activity.</p>
          ) : (
            <ul className="space-y-3">
              {recentActivity.map((item) => (
                <li key={item.id} className="border-b border-border/60 pb-3 text-sm last:border-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium">{item.summary}</p>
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
        </CardContent>
      </Card>
    </div>
  );
}
