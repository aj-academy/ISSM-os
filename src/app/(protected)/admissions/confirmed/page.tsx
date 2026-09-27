import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ConfirmedAdmissionsWorkspace } from "@/components/admissions/confirmed-admissions-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  ADMISSION_CONFIRMATION_STATUSES,
  ADMISSION_STUDENT_HANDOVER_STATUSES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  type AdmissionConfirmationStatus,
  type AdmissionStudentHandoverStatus,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAdmissionConfirmations } from "@/server/services/admissions/admission-confirmations";

export const dynamic = "force-dynamic";

export default async function AdmissionsConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const statusRaw = typeof params.status === "string" ? params.status : undefined;
  const status =
    statusRaw === "READY" ||
    ADMISSION_CONFIRMATION_STATUSES.includes(statusRaw as AdmissionConfirmationStatus)
      ? (statusRaw as AdmissionConfirmationStatus | "READY")
      : undefined;
  const handoverRaw =
    typeof params.handoverStatus === "string" ? params.handoverStatus : undefined;
  const handoverStatus =
    handoverRaw === "NONE" ||
    ADMISSION_STUDENT_HANDOVER_STATUSES.includes(handoverRaw as AdmissionStudentHandoverStatus)
      ? (handoverRaw as AdmissionStudentHandoverStatus | "NONE")
      : undefined;
  const search = typeof params.search === "string" ? params.search : undefined;

  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof listAdmissionConfirmations>> = [];

  if (configured) {
    try {
      items = await listAdmissionConfirmations({ status, handoverStatus, search });
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Confirmed admissions could not be loaded.";
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title="Confirmed Admissions"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent={handoverStatus === "PENDING" ? "confirmed-handover" : "confirmed"}
      module="ADMISSIONS"
      pageSubtitle="Confirm admissions and hand over students to Academics"
    >
      <ConfirmedAdmissionsWorkspace
        items={items}
        status={status}
        handoverStatus={handoverStatus}
        search={search}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </DashboardShell>
  );
}
