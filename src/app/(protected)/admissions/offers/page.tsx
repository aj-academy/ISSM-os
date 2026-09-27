import { DashboardShell } from "@/components/layout/dashboard-shell";
import { OffersWorkspace } from "@/components/admissions/offers-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  ADMISSION_OFFER_STATUSES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  type AdmissionOfferStatus,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listOffers } from "@/server/services/admissions/offers";

export const dynamic = "force-dynamic";

export default async function AdmissionsOffersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const statusRaw = typeof params.status === "string" ? params.status : undefined;
  const status = ADMISSION_OFFER_STATUSES.includes(statusRaw as AdmissionOfferStatus)
    ? (statusRaw as AdmissionOfferStatus)
    : undefined;
  const search = typeof params.search === "string" ? params.search : undefined;
  const expiringSoon =
    params.expiringSoon === "true" || params.expiringSoon === "on";

  let loadError: string | undefined;
  let offers: Awaited<ReturnType<typeof listOffers>> = [];

  if (configured) {
    try {
      offers = await listOffers({ status, search, expiringSoon });
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Offers could not be loaded.";
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  const offerSidebarCurrent =
    status === "DRAFT"
      ? "offers-draft"
      : status === "ISSUED"
        ? "offers-issued"
        : status === "ACCEPTED"
          ? "offers-accepted"
          : status === "DECLINED"
            ? "offers-declined"
            : "offers";

  return (
    <DashboardShell
      title="Offers"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent={offerSidebarCurrent}
      module="ADMISSIONS"
      pageSubtitle="Issue, accept, and manage admission offers"
    >
      <OffersWorkspace
        offers={offers}
        status={status}
        search={search}
        expiringSoon={expiringSoon}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </DashboardShell>
  );
}
