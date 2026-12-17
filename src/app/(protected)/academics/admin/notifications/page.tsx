import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { DirectFacultyNotificationWorkspace } from "@/components/notifications/direct-faculty-notification-workspace";
import { adminOpsSubnav } from "@/lib/academics/role-desk-nav";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listAuthorizedDirectFacultyRecipients,
  listSentDirectFacultyNotifications,
} from "@/server/services/notifications/direct-faculty";
import { listOwnNotifications } from "@/server/services/notifications/inbox";

export const dynamic = "force-dynamic";

export default async function SuperAdminNotificationsPage() {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let inboxLoadError: string | undefined;
  let directLoadError: string | undefined;

  const [inboxItems, recipients, history] = configured
    ? await Promise.all([
        listOwnNotifications().catch((error) => {
          inboxLoadError = isAppError(error) ? error.safeMessage : "Notifications could not be loaded.";
          return [];
        }),
        listAuthorizedDirectFacultyRecipients().catch((error) => {
          directLoadError = isAppError(error)
            ? error.safeMessage
            : "Authorized faculty directory could not be loaded.";
          return [];
        }),
        listSentDirectFacultyNotifications(25).catch((error) => {
          directLoadError =
            directLoadError ??
            (isAppError(error) ? error.safeMessage : "Sent notification history could not be loaded.");
          return [];
        }),
      ])
    : [[], [], []];

  return (
    <AcademicsDeskPageChrome
      title="Notifications"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminOpsSubnav()}
      subnavAriaLabel="Operations"
    >
      <DirectFacultyNotificationWorkspace
        inboxItems={inboxItems}
        initialRecipients={recipients}
        initialHistory={history}
        inboxLoadError={inboxLoadError}
        directLoadError={directLoadError}
        senderRoleLabel="Academics Admin"
      />
    </AcademicsDeskPageChrome>
  );
}
