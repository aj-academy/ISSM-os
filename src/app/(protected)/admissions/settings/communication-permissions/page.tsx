import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { StaffCommunicationPermissionsPanel } from "@/components/admissions/staff-communication-permissions";
import { isAppError } from "@/lib/errors/app-error";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { listStaffCommunicationPermissions } from "@/server/services/admissions/communications/staff-communication-grants";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function StaffCommunicationPermissionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAdmissionsUser();
  if (!ctx.studentCommunication.canManageCommunicationPermissions) {
    redirect("/unauthorized");
  }
  const params = await searchParams;
  const search = typeof params.search === "string" ? params.search : "";
  const selectedUserId = typeof params.staff === "string" ? params.staff : "";
  let rows: Awaited<ReturnType<typeof listStaffCommunicationPermissions>>["rows"] = [];
  let history: Awaited<ReturnType<typeof listStaffCommunicationPermissions>>["history"] = [];
  let loadError: string | null = null;
  try {
    const loaded = await listStaffCommunicationPermissions(search);
    rows = loaded.rows;
    history = loaded.history;
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Communication permissions could not be loaded.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Communication permissions" pageSubtitle="Admissions staff email access" />
      {loadError ? (
        <p className="px-4 py-6 text-sm" role="alert">
          {loadError}
        </p>
      ) : (
        <StaffCommunicationPermissionsPanel
          rows={rows}
          history={history}
          search={search}
          selectedUserId={selectedUserId}
        />
      )}
    </>
  );
}
