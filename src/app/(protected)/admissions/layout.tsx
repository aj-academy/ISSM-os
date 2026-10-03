import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getAdmissionsDashboardContext } from "@/server/services/admissions/memberships";

/**
 * Persistent Admissions chrome.
 * Route pages may override topbar subtitle/breadcrumbs via `<ShellPageChrome />`.
 */
export default async function AdmissionsLayout({ children }: { children: ReactNode }) {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const context = configured
    ? await getAdmissionsDashboardContext().catch(() => null)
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
      institutionLabel={context?.institutionName}
      institutionShortName={context?.institutionShortName}
    >
      {children}
    </DashboardShell>
  );
}
