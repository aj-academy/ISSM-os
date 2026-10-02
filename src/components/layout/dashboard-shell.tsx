import { Suspense, type ReactNode } from "react";
import {
  IssmAppShell,
  type IssmBreadcrumb,
} from "@/components/layout/issm-app-shell";
import { NotificationBell } from "@/components/notifications/notification-bell";
import type { OsModule } from "@/lib/modules/catalog";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { listAuthorizedModules } from "@/server/authz/modules";
import { requireActiveUser } from "@/server/authz/require-user";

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
  children?: ReactNode;
}) {
  let modules: Awaited<ReturnType<typeof listAuthorizedModules>> = [];
  try {
    const session = await requireActiveUser();
    modules = await listAuthorizedModules(session.user.id);
  } catch {
    modules = [];
  }

  const sidebarLinks = resolveSidebarLinks(roleLabel, module);
  const showNotifications = module === "ACADEMICS" && roleLabel !== "Global Super Admin";
  /** Same Academics ops chrome for all Academics roles (visual only — authz unchanged). */
  const academicAdminChrome =
    module === "ACADEMICS" &&
    (roleLabel === "Admin" ||
      roleLabel === "Super Admin" ||
      roleLabel === "Module Admin" ||
      roleLabel === "Faculty Coordinator" ||
      roleLabel === "Faculty" ||
      roleLabel === "Student");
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
  // Admissions keeps the title in the compact topbar — avoid a second h1 block.
  const hidePageTitle =
    suppressPageTitle ?? (module === "ADMISSIONS" || opsChrome);

  return (
    <IssmAppShell
      module={module}
      productLabel={productLabel}
      pageTitle={title}
      pageSubtitle={pageSubtitle ?? (opsChrome || module === "ADMISSIONS" ? undefined : roleLabel)}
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
      headerExtras={
        showNotifications ? (
          <Suspense
            fallback={
              <span
                className="inline-flex h-9 w-9 items-center justify-center"
                aria-hidden
              />
            }
          >
            <NotificationBell roleLabel={roleLabel} iconOnly={opsChrome} />
          </Suspense>
        ) : null
      }
    >
      {children}
    </IssmAppShell>
  );
}
