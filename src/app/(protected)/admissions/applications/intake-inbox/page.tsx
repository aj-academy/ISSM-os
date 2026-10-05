import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsApplicationIntakeInbox } from "@/components/admissions/application-intake-inbox";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listOpenOfferingsForApplications } from "@/server/services/admissions/applications";
import {
  listApplicationIntakeInbox,
  type ApplicationIntakeInboxItem,
} from "@/server/services/admissions/application-intake-inbox";

export const dynamic = "force-dynamic";

export default async function AdmissionsApplicationIntakeInboxPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let items: ApplicationIntakeInboxItem[] = [];
  let offerings: Array<{ id: string; label: string }> = [];

  if (configured && ctx.canManageApplications) {
    try {
      const [inbox, open] = await Promise.all([
        listApplicationIntakeInbox(),
        listOpenOfferingsForApplications(),
      ]);
      items = inbox;
      offerings = open.map((offering) => ({ id: offering.id, label: offering.label }));
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "The intake inbox could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Intake inbox" pageSubtitle="Admissions" />
      <AdmissionsApplicationIntakeInbox
        items={items}
        offerings={offerings}
        canManage={ctx.canManageApplications}
        configured={configured}
        loadError={loadError}
      />
    </>
  );
}
