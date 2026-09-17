import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function AdmissionsAdminPage() {
  const session = await guardModuleRoleRoute("ADMISSIONS", ["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);

  return (
    <DashboardShell
      title="Admissions Admin"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="admin"
      module="ADMISSIONS"
      pageSubtitle="Admissions module administration"
    >
      <Card>
        <CardHeader>
          <CardTitle>Admissions Admin</CardTitle>
          <CardDescription>
            Module Admin shell for Admissions. Team Access and staff workflows stay under the
            Admissions dashboard.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Link href="/admissions/dashboard" className="font-bold text-[var(--issm-brand-dark)] hover:underline">
            Open Admissions dashboard
          </Link>
          <div>
            <Link href="/admissions/team" className="font-bold text-[var(--issm-brand-dark)] hover:underline">
              Manage team access
            </Link>
          </div>
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
