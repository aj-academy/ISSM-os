import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { CompanyProfileView } from "@/components/placement/company-profile-data";
import { adminPlacementSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function AcademicsPlacementCompanyProfilePage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { companyId } = await params;

  return (
    <AcademicsDeskPageChrome
      title="Company"
      backFallbackHref={academicsPath("/academics/admin/placement/companies")}
      subnavItems={adminPlacementSubnav()}
      subnavAriaLabel="Placement"
    >
      <CompanyProfileView companyId={companyId} drivesBasePath={ACADEMICS_PLACEMENT_DRIVES} />
    </AcademicsDeskPageChrome>
  );
}
