import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsApplicationImportWorkspace } from "@/components/admissions/application-import-workspace";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";

export const dynamic = "force-dynamic";

export default async function AdmissionsApplicationImportPage() {
  const ctx = await guardAdmissionsStaffRoute();
  return (
    <>
      <ShellPageChrome pageTitle="Import applications" pageSubtitle="Admissions" />
      <AdmissionsApplicationImportWorkspace canManage={ctx.canManageApplications} />
    </>
  );
}
