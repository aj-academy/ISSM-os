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

export const dynamic = "force-dynamic";

/**
 * Persistent Admissions shell. Sidebar / logo / user stay mounted while
 * route `loading.tsx` and page content swap in the main content region.
 */
export default async function AdmissionsLayout({ children }: { children: ReactNode }) {
  const fallback = await guardAdmissionsStaffRoute();
  let roleLabel = admissionsRoleLabel(fallback);
  let userName = fallback.session.user.full_name;
  let institutionLabel: string | undefined;
  let institutionShortName: string | null | undefined;

  if (isPublicSupabaseConfigured()) {
    try {
      const context = await getAdmissionsDashboardContext();
      roleLabel = context.roleLabel;
      userName = context.session.user.full_name;
      institutionLabel = context.institutionName;
      institutionShortName = context.institutionShortName;
    } catch {
      // Page-level guards / error states remain authoritative for data failures.
    }
  }

  let modules: Awaited<ReturnType<typeof listAuthorizedModules>> = [];
  try {
    modules = await listAuthorizedModules(fallback.session.user.id);
  } catch {
    modules = [];
  }

  const sidebarLinks = resolveSidebarLinks(roleLabel, "ADMISSIONS");

  return (
    <AdmissionsAppFrame
      userName={userName}
      roleLabel={roleLabel}
      sidebarLinks={sidebarLinks}
      modules={modules}
      institutionLabel={institutionLabel}
      institutionShortName={institutionShortName}
    >
      {children}
    </AdmissionsAppFrame>
  );
}
