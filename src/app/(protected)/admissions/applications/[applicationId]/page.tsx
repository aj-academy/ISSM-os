import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsApplicationDetail } from "@/components/admissions/application-detail";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  getApplication,
  listOpenOfferingsForApplications,
} from "@/server/services/admissions/applications";

export const dynamic = "force-dynamic";

export default async function AdmissionsApplicationDetailPage({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { applicationId } = await params;
  const configured = isPublicSupabaseConfigured();

  if (!configured) {
    notFound();
  }

  let application: Awaited<ReturnType<typeof getApplication>> | null = null;
  let openOfferings: Awaited<ReturnType<typeof listOpenOfferingsForApplications>> = [];
  try {
    [application, openOfferings] = await Promise.all([
      getApplication(applicationId),
      listOpenOfferingsForApplications(),
    ]);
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
    <DashboardShell
      title="Application detail"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="applications"
      module="ADMISSIONS"
      pageSubtitle={application.application_number}
    >
      <AdmissionsApplicationDetail
        application={application}
        openOfferings={openOfferings}
        institutionId={ctx.session.user.institution_id}
        canManageApplications={ctx.canManageApplications}
        roleLabel={roleLabel}
      />
    </DashboardShell>
  );
}
