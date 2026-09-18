import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getAdmissionsDashboardContext } from "@/server/services/admissions/memberships";

export const dynamic = "force-dynamic";

export default async function AdmissionsDashboardPage() {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const context = configured
    ? await getAdmissionsDashboardContext().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Admissions dashboard could not be loaded.";
        return null;
      })
    : null;
  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? (ctx.canManageTeam ? "Admin" : "Admissions");

  return (
    <DashboardShell
      title="Admissions"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="dashboard"
      module="ADMISSIONS"
      pageSubtitle="Admission Command Center"
    >
      <div className="space-y-6">
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>Database is not configured</CardTitle>
              <CardDescription>
                Admissions foundation screens are available in code. Connect the development
                Supabase project before managing team access.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {loadError ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to load Admissions status</CardTitle>
              <CardDescription>{loadError}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>Admissions foundation</CardTitle>
            <CardDescription>
              Staff access is ready. Lead management, applications, documents and selection workflows will be introduced through the upcoming Admissions phases.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              <span className="font-bold">Your Admissions role:</span> {roleLabel}
            </p>
            <p>
              <span className="font-bold">Institution:</span>{" "}
              {context?.institutionName ?? "Current institution"}
              {context?.institutionShortName ? ` (${context.institutionShortName})` : null}
            </p>
            <p className="text-muted-foreground">
              Access requires an active College OS session, explicit ADMISSIONS module access, and
              either Global Super Admin / Admissions Admin or an active Admissions staff membership.
            </p>
          </CardContent>
        </Card>
        {ctx.canManageTeam ? (
          <Card>
            <CardHeader>
              <CardTitle>Team Access</CardTitle>
              <CardDescription>
                Assign one Admissions role to existing institution users. This does not create
                applicants or change global roles.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link href="/admissions/team">Open Team Access</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <p className="text-sm text-muted-foreground">
            Team Access is managed by a Global Super Admin or Admissions Admin.
          </p>
        )}
        <Link
          href="/"
          className="inline-block text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline"
        >
          Back to Module Selection
        </Link>
      </div>
    </DashboardShell>
  );
}
