import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { notFound } from "next/navigation";
import { AdmissionsLeadImportBatchDetail } from "@/components/admissions/lead-import-batch-detail";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { canDeleteAdmissionsImportHistory, guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listEligibleCounsellors } from "@/server/services/admissions/lead-assignment";
import { getLeadImportBatch } from "@/server/services/admissions/lead-import";

export const dynamic = "force-dynamic";

export default async function AdmissionsLeadImportBatchDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ batchId: string }>;
  searchParams: Promise<{ page?: string | string[]; pageSize?: string | string[]; filter?: string | string[] }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const [{ batchId }, paging] = await Promise.all([params, searchParams]);
  if (!isPublicSupabaseConfigured()) notFound();

  let detail: Awaited<ReturnType<typeof getLeadImportBatch>> | null = null;
  let staffById = new Map<string, string>();

  try {
    const [detailResult, staff] = await Promise.all([
      getLeadImportBatch(batchId, paging),
      listEligibleCounsellors(),
    ]);
    detail = detailResult;
    staffById = new Map(staff.map((person) => [person.id, person.full_name]));
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <>
      <ShellPageChrome
        pageTitle="Import batch"
      />


      <AdmissionsLeadImportBatchDetail
        detail={detail}
        staffNamesById={Object.fromEntries(staffById)}
        canManageLeadOps={ctx.canManageLeadOps}
        canBulkImportLeads={ctx.canBulkImportLeads}
        canDeleteHistory={canDeleteAdmissionsImportHistory(ctx)}
        roleLabel={roleLabel}
      />
    
    </>
  );
}
