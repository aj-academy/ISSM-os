import { type ReactNode } from "react";
import { AdmissionsChromeSync } from "@/components/layout/admissions-chrome";
import {
  IssmAppShell,
  type IssmBreadcrumb,
} from "@/components/layout/issm-app-shell";
import { AdmissionsNotificationBell } from "@/components/notifications/admissions-notification-bell";
import { academicsPath } from "@/lib/modules/paths";
import type { OsModule } from "@/lib/modules/catalog";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { listAuthorizedModules } from "@/server/authz/modules";
import { requireActiveUser } from "@/server/authz/require-user";
import type { CampusView } from "@/lib/campus/view-context";
import { loadDashboardCampusView } from "@/server/services/campuses/access";
import { isRetentionGovernanceEnabled } from "@/server/services/data-protection/retention-governance-gate";
import { isDrCenterEnabled } from "@/server/services/disaster-recovery/dr-center-gate";

export async function DashboardShell({
  title,
  roleLabel,
  userName,
  sidebarCurrent,
  module = "ACADEMICS",
  productLabel,
  pageSubtitle,
  suppressPageTitle,
  institutionLabel,
  institutionShortName,
  breadcrumbs,
  authorizedModules,
  campusView: campusViewProp,
  children,
}: {
  title: string;
  roleLabel: string;
  userName: string;
  sidebarCurrent: string;
  module?: OsModule;
  productLabel?: string;
  pageSubtitle?: string;
  /** Hide the page h1 (Academic Admin dashboard content starts immediately). */
  suppressPageTitle?: boolean;
  institutionLabel?: string;
  institutionShortName?: string | null;
  breadcrumbs?: IssmBreadcrumb[];
  /** When provided by a parent layout, skip a second module-access round trip. */
  authorizedModules?: OsModule[];
  campusView?: CampusView | null;
  children?: ReactNode;
}) {
  /**
   * Admissions uses a persistent route-group layout (`admissions/layout.tsx`)
   * so the sidebar stays mounted during navigation. Sync chrome only — do not
   * nest a second IssmAppShell.
   */
  if (module === "ADMISSIONS") {
    return (
      <>
        <AdmissionsChromeSync
          pageTitle={title}
          pageSubtitle={pageSubtitle}
          sidebarCurrent={sidebarCurrent}
        />
        {children}
      </>
    );
  }

  let modules: Awaited<ReturnType<typeof listAuthorizedModules>> = authorizedModules ?? [];
  let campusView: CampusView | null = campusViewProp ?? null;
  const needsModules = authorizedModules === undefined || authorizedModules.length === 0;
  if (needsModules || campusViewProp === undefined) {
    try {
      const session = await requireActiveUser();
      const [authorized, campus] = await Promise.all([
        needsModules
          ? listAuthorizedModules(session.user.id).catch(() => [] as OsModule[])
          : Promise.resolve(authorizedModules),
        campusViewProp === undefined
          ? loadDashboardCampusView(roleLabel).catch(() => null)
          : Promise.resolve(campusViewProp),
      ]);
      modules = authorized;
      campusView = campus;
    } catch {
      if (needsModules) modules = [];
      if (campusViewProp === undefined) campusView = null;
    }
  }

  const retentionEnabled = isRetentionGovernanceEnabled();
  const drCenterEnabled = isDrCenterEnabled();
  const sidebarLinks = resolveSidebarLinks(roleLabel, module).filter((link) => {
    // Default-OFF Phase 5A: hide Retention nav until env flag is explicitly enabled.
    if (link.key === "data-protection-retention" && !retentionEnabled) return false;
    // Default-OFF Phase 6A: hide Disaster Recovery nav until env flag is explicitly enabled.
    if (link.key === "data-protection-disaster-recovery" && !drCenterEnabled) return false;
    return true;
  });
  const showNotifications = module === "ACADEMICS";
  /** Same Academics ops chrome for all Academics roles (visual only — authz unchanged). */
  const academicAdminChrome =
    module === "ACADEMICS" &&
    (roleLabel === "Admin" ||
      roleLabel === "Super Admin" ||
      roleLabel === "Module Admin" ||
      roleLabel === "Faculty Coordinator" ||
      roleLabel === "Faculty" ||
      roleLabel === "Student" ||
      // Global Super Admin console reuses Academics CRM chrome (visual only).
      roleLabel === "Global Super Admin");
  /**
   * Placement uses the same outer shell chrome as Academics Admin (visual only).
   * Does not change Placement authorization, dashboards, or P1–P9 business logic.
   */
  const placementsOpsChrome =
    module === "PLACEMENTS" &&
    (roleLabel === "Placement Head" ||
      roleLabel === "Placement Coordinator" ||
      roleLabel === "Student");
  const opsChrome = academicAdminChrome || placementsOpsChrome;
  const hidePageTitle = suppressPageTitle ?? opsChrome;

  const academicsNotificationInboxHref =
    roleLabel === "Student"
      ? academicsPath("/academics/student/notifications")
      : roleLabel === "Faculty"
        ? academicsPath("/academics/faculty/notifications")
        : roleLabel === "Faculty Coordinator"
          ? academicsPath("/academics/coordinator/notifications")
          : academicsPath("/academics/admin/notifications");

  return (
    <IssmAppShell
      module={module}
      productLabel={productLabel}
      pageTitle={title}
      pageSubtitle={pageSubtitle ?? (opsChrome ? undefined : roleLabel)}
      userName={userName}
      roleLabel={roleLabel}
      sidebarLinks={sidebarLinks}
      sidebarCurrent={sidebarCurrent}
      modules={modules}
      chrome={opsChrome ? "academic-admin" : "default"}
      suppressPageTitle={hidePageTitle}
      institutionLabel={institutionLabel}
      institutionShortName={institutionShortName}
      breadcrumbs={breadcrumbs}
      campusView={campusView}
      headerExtras={
        showNotifications ? (
          <AdmissionsNotificationBell
            inboxHref={academicsNotificationInboxHref}
            settingsHref={null}
            emptyDescription="New academic notices, document requests, marks, and updates will appear here."
            openMode="direct"
          />
        ) : null
      }
    >
      {/* Toast + confirm providers mount in (protected)/layout via IssmFeedbackProvider. */}
      {children}
    </IssmAppShell>
  );
}
