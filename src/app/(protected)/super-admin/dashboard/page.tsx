import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminDashboardPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <DashboardShell
      title="Global Super Admin"
      roleLabel="Global Super Admin"
      productLabel="Global Platform"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      pageSubtitle="Institution-wide platform console"
    >
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Platform overview</CardTitle>
            <CardDescription>
              Manage users, module access, and module admins across Academics, Admissions, and
              Placements. Module business data stays inside each product module.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {globalSuperAdminNavLinks
              .filter((link) => link.key !== "dashboard")
              .map((link) => (
                <Link
                  key={link.key}
                  href={link.href}
                  className="rounded-md border border-border px-3 py-3 text-sm font-semibold hover:bg-secondary"
                >
                  {link.label}
                </Link>
              ))}
          </CardContent>
        </Card>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/academics/admin" className="font-bold text-[var(--issm-brand-dark)] hover:underline">
            Open Academics Admin
          </Link>
          <Link href="/admissions/admin" className="font-bold text-[var(--issm-brand-dark)] hover:underline">
            Open Admissions Admin
          </Link>
          <Link href="/placements/admin" className="font-bold text-[var(--issm-brand-dark)] hover:underline">
            Open Placements Admin
          </Link>
        </div>
      </div>
    </DashboardShell>
  );
}
