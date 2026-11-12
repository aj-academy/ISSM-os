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
 * Persistent Admissions chrome.
 *
 * - Sidebar / logo / nav / user stay mounted across route transitions.
 * - Route pages override topbar metadata via `<ShellPageChrome />` (from main).
 * - `AdmissionsAppFrame` keeps pathname-derived sidebar highlighting and
 *   shell-less print/letter surfaces (from the command-center redesign).
 * - Campus Viewing is intentionally not loaded: Admissions is institution-wide;
 *   awarding university is a destination attribute selected at confirmation.
 */
export default async function AdmissionsLayout({ children }: { children: ReactNode }) {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  // Overlap institution chrome + module switcher reads after auth is cached.
  const [context, modules] = configured
    ? await Promise.all([
        getAdmissionsDashboardContext().catch(() => null),
        listAuthorizedModules(fallback.session.user.id).catch(() => []),
      ])
    : [null, [] as Awaited<ReturnType<typeof listAuthorizedModules>>];

  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? admissionsRoleLabel(fallback);
  const userName = ctx.session.user.full_name;
  const institutionLabel = context?.institutionName;
  const institutionShortName = context?.institutionShortName;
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
