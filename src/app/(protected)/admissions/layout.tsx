import type { ReactNode } from "react";
import { AdmissionsAppFrame } from "@/components/layout/admissions-chrome";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAuthorizedModules } from "@/server/authz/modules";
import {
  admissionsRoleLabel,
  getAdmissionsDashboardContext,
} from "@/server/services/admissions/memberships";
import { loadDashboardCampusView } from "@/server/services/campuses/access";

export const dynamic = "force-dynamic";

/**
 * Persistent Admissions chrome.
 *
 * - Sidebar / logo / nav / user stay mounted across route transitions.
 * - Route pages override topbar metadata via `<ShellPageChrome />` (from main).
 * - `AdmissionsAppFrame` keeps pathname-derived sidebar highlighting and
 *   shell-less print/letter surfaces (from the command-center redesign).
 */
export default async function AdmissionsLayout({ children }: { children: ReactNode }) {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const context = configured
    ? await getAdmissionsDashboardContext().catch(() => null)
    : null;
  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? admissionsRoleLabel(fallback);
  const userName = ctx.session.user.full_name;
  const institutionLabel = context?.institutionName;
  const institutionShortName = context?.institutionShortName;

  let modules: Awaited<ReturnType<typeof listAuthorizedModules>> = [];
  try {
    modules = await listAuthorizedModules(ctx.session.user.id);
  } catch {
    modules = [];
  }

  const sidebarLinks = resolveSidebarLinks(roleLabel, "ADMISSIONS");
  const campusView = await loadDashboardCampusView(roleLabel).catch(() => null);

  return (
    <AdmissionsAppFrame
      userName={userName}
      roleLabel={roleLabel}
      sidebarLinks={sidebarLinks}
      modules={modules}
      institutionLabel={institutionLabel}
      institutionShortName={institutionShortName}
      campusView={campusView}
    >
      {children}
    </AdmissionsAppFrame>
  );
}
