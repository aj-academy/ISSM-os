import type { ReactNode } from "react";
import { AcademicToastProvider } from "@/components/academic/academic-toast";
import { AdmissionsAppFrame } from "@/components/layout/admissions-chrome";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import { ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS } from "@/lib/notifications/arrival-toast-autodismiss";
import { isWebPushEnabled } from "@/lib/notifications/v1-config";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAuthorizedModules } from "@/server/authz/modules";
import { isNotificationsEnabledForCurrentUser } from "@/server/services/notifications/v1-inbox";
import {
  admissionsRoleLabel,
  getAdmissionsDashboardContext,
} from "@/server/services/admissions/memberships";

/** Temporary Admissions action toasts (success/info/warning/error). */
const ADMISSIONS_TOAST_DURATION_MS = ADMISSIONS_NOTIFICATION_ARRIVAL_DISMISS_MS;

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
  const configured = isPublicSupabaseConfigured();
  // Prefer a single context load; requireAdmissionsUser is request-memoized so a
  // guard fallback stays cheap if institution chrome fails.
  const notificationsEnabledPromise = isNotificationsEnabledForCurrentUser();
  const context = configured ? await getAdmissionsDashboardContext().catch(() => null) : null;
  const fallback = context ? null : await guardAdmissionsStaffRoute();
  const notificationsEnabled = await notificationsEnabledPromise;
  const ctx = context ?? fallback!;
  const roleLabel = context?.roleLabel ?? admissionsRoleLabel(fallback!);
  const userName = ctx.session.user.full_name;
  const institutionLabel = context?.institutionName;
  const institutionShortName = context?.institutionShortName;

  const sidebarLinks = resolveSidebarLinks(roleLabel, "ADMISSIONS", {
    canBulkImportLeads: ctx.canBulkImportLeads,
  });
  const modules = await listAuthorizedModules(ctx.session.user.id).catch(
    () => [] as Awaited<ReturnType<typeof listAuthorizedModules>>,
  );
  const webPushEnabled = notificationsEnabled && isWebPushEnabled();
  const vapidPublicKey = webPushEnabled ? getServerEnv().VAPID_PUBLIC_KEY.trim() || null : null;

  return (
    <AdmissionsAppFrame
      userName={userName}
      roleLabel={roleLabel}
      sidebarLinks={sidebarLinks}
      modules={modules}
      institutionLabel={institutionLabel}
      institutionShortName={institutionShortName}
      notificationConfig={{
        enabled: notificationsEnabled,
        webPushEnabled,
        vapidPublicKey,
        userId: ctx.session.user.id,
        institutionId: ctx.session.user.institution_id,
      }}
    >
      <AcademicToastProvider defaultDurationMs={ADMISSIONS_TOAST_DURATION_MS}>
        {children}
      </AcademicToastProvider>
    </AdmissionsAppFrame>
  );
}
