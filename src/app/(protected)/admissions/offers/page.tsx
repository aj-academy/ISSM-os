import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { OffersWorkspace } from "@/components/admissions/offers-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionOfferListFilterSchema } from "@/lib/validation/admissions";
import {
  ADMISSION_OFFER_STATUSES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  type AdmissionOfferStatus,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAwardingUniversities } from "@/server/services/admissions/awarding-universities";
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
  const filters = admissionOfferListFilterSchema.parse({
    status,
    search,
    expiringSoon,
    awardingUniversityId:
      typeof params.awardingUniversityId === "string" ? params.awardingUniversityId : "",
  });

  let loadError: string | undefined;
  let offers: Awaited<ReturnType<typeof listOffers>> = [];
  let universities: Array<{ id: string; name: string; code: string }> = [];

  if (configured) {
    const [offerOutcome, universityOutcome] = await Promise.allSettled([
      listOffers(filters),
      listAwardingUniversities({ status: "ACTIVE" }),
    ]);
    if (offerOutcome.status === "fulfilled") {
      offers = offerOutcome.value;
    } else {
      const error = offerOutcome.reason;
      loadError = isAppError(error) ? error.safeMessage : "Offers could not be loaded.";
    }
    if (universityOutcome.status === "fulfilled") {
      universities = universityOutcome.value.map((row) => ({
        id: row.id,
        name: row.name,
        code: row.code,
      }));
    }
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
        pageTitle="Offers"
      />


      <OffersWorkspace
        offers={offers}
        universities={universities}
        status={filters.status}
        search={filters.search ?? undefined}
        expiringSoon={filters.expiringSoon}
        awardingUniversityId={filters.awardingUniversityId}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    
    </>
  );
}
