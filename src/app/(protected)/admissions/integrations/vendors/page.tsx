import { VendorsAdminWorkspace } from "@/components/admissions/vendors-admin-workspace";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import {
  assertCanManageAdmissionVendors,
  canManageAdmissionVendors,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { listAdmissionVendorDirectory } from "@/server/services/admissions/vendors";

export const dynamic = "force-dynamic";

export default async function AdmissionsVendorsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionVendors(
    canManageAdmissionVendors(
      ctx.session.roles,
      true,
      ctx.session.moduleRoles,
      ctx.membership?.role_code ?? null,
    ),
  );

  const params = (await searchParams) ?? {};
  const pageRaw = Array.isArray(params.page) ? params.page[0] : params.page;
  const page = Math.max(1, Number(pageRaw) || 1);

  const directory = await listAdmissionVendorDirectory({
    page,
    pageSize: 20,
  });

  return (
    <>
      <ShellPageChrome
        pageTitle="Vendor Management"
        pageSubtitle="Manage lead-source partners, vendor contacts and portal access."
      />
      <VendorsAdminWorkspace
        initialRows={directory.rows}
        total={directory.total}
        page={directory.page}
        pageSize={directory.pageSize}
      />
    </>
  );
}
