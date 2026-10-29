import { VendorsAdminWorkspace } from "@/components/admissions/vendors-admin-workspace";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import {
  assertCanManageAdmissionVendors,
  canManageAdmissionVendors,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import {
  getAdmissionVendorVolume,
  listAdmissionVendors,
} from "@/server/services/admissions/vendors";
import { listVendorUsers } from "@/server/services/admissions/vendor-users";

export const dynamic = "force-dynamic";

export default async function AdmissionsVendorsPage() {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionVendors(
    canManageAdmissionVendors(
      ctx.session.roles,
      true,
      ctx.session.moduleRoles,
      ctx.membership?.role_code ?? null,
    ),
  );

  const vendors = await listAdmissionVendors();
  const usersByVendor: Record<string, Awaited<ReturnType<typeof listVendorUsers>>> = {};
  const volumes: Record<string, { total: number; duplicates: number; created: number }> = {};

  for (const vendor of vendors) {
    usersByVendor[vendor.id] = await listVendorUsers(vendor.id);
    volumes[vendor.id] = await getAdmissionVendorVolume(vendor.id);
  }

  return (
    <>
      <ShellPageChrome
        pageTitle="Vendors"
        pageSubtitle="Manage Admissions vendor organisations and portal users."
      />
      <VendorsAdminWorkspace
        vendors={vendors}
        usersByVendor={usersByVendor}
        volumes={volumes}
      />
    </>
  );
}
