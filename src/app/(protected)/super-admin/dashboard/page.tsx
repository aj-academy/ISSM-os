import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

const QUICK_LINKS = [
  {
    href: "/super-admin/users",
    label: "Users / Staff",
    description: "Search directory, view access, activate or deactivate accounts.",
  },
  {
    href: "/super-admin/module-access",
    label: "Module Access",
    description: "Grant or revoke Academics, Admissions, and Placements entry.",
  },
  {
    href: "/super-admin/admins",
    label: "Admins",
    description: "Assign or revoke Module Admin roles per product module.",
  },
] as const;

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
              Manage users, module access, and module admins. Module business data stays inside each
              product module.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {QUICK_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-md border border-border px-3 py-3 hover:bg-secondary"
              >
                <div className="text-sm font-semibold">{link.label}</div>
                <p className="mt-1 text-xs text-muted-foreground">{link.description}</p>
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
