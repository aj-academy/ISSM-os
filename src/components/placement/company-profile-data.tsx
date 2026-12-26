import { CompanyProfile } from "@/components/placement/company-profile";
import { isAppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { parseDriveListQuery } from "@/lib/placement/drive-query";
import { getPlacementCompany } from "@/server/services/placement/companies";
import { listPlacementDrives } from "@/server/services/placement/drives";
import { listPlacementCompanyReport } from "@/server/services/placement/reports";
import type { PlacementCompanyReportRow } from "@/lib/placement/reports-types";
import type { PlacementDrive } from "@/types/placement";

export async function CompanyProfileView({
  companyId,
  drivesBasePath,
}: {
  companyId: string;
  drivesBasePath: string;
}) {
  if (!isPublicSupabaseConfigured()) {
    return <p className="text-sm">This page cannot be loaded right now. Try again later or contact your administrator.</p>;
  }

  let company: Awaited<ReturnType<typeof getPlacementCompany>> | null = null;
  let drives: PlacementDrive[] = [];
  let report: PlacementCompanyReportRow | null = null;
  let loadError: string | null = null;
  try {
    company = await getPlacementCompany(companyId);
    try {
      const list = await listPlacementDrives(
        parseDriveListQuery({ page: 1, pageSize: 50, status: "ALL", companyId, search: "" }),
      );
      drives = list.items;
    } catch {
      drives = [];
    }
    try {
      const reportPage = await listPlacementCompanyReport({ page: 1, pageSize: 100 });
      report = reportPage.items.find((row) => row.company_id === companyId) ?? null;
    } catch {
      report = null;
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Company could not be loaded.";
  }

  if (!company) {
    return <p className="text-sm">{loadError ?? "Company could not be loaded."}</p>;
  }
  return <CompanyProfile company={company} drives={drives} drivesBasePath={drivesBasePath} report={report} />;
}
