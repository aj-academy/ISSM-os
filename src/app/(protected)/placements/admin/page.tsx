import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PLACEMENTS_COMPANIES, PLACEMENTS_DASHBOARD, PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function PlacementsAdminPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);

  return (
    <DashboardShell
      title="Placements Admin"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="admin"
      module="PLACEMENTS"
      pageSubtitle="Placements module administration"
    >
      <Card>
        <CardHeader>
          <CardTitle>Placements Admin</CardTitle>
          <CardDescription>
            Module Admin shell for Placements. Companies and drives remain the operational surfaces.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-4 text-sm">
          <Link href={PLACEMENTS_DASHBOARD} className="font-bold text-[var(--issm-brand-dark)] hover:underline">
            Dashboard
          </Link>
          <Link href={PLACEMENTS_COMPANIES} className="font-bold text-[var(--issm-brand-dark)] hover:underline">
            Companies
          </Link>
          <Link href={PLACEMENTS_DRIVES} className="font-bold text-[var(--issm-brand-dark)] hover:underline">
            Drives
          </Link>
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
