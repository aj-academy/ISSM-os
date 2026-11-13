"use server";

import { isAppError } from "@/lib/errors/app-error";
import {
  listOpenOfferingsForApplications,
  getOperationalCampus,
} from "@/server/services/admissions/applications";
import {
  listActiveOfferingUniversityOptions,
  listAwardingUniversities,
} from "@/server/services/admissions/awarding-universities";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { requireAdmissionsUser } from "@/server/authz/admissions";

export type ApplicationsFilterChrome = {
  openOfferings: Awaited<ReturnType<typeof listOpenOfferingsForApplications>>;
  offeringUniversities: Awaited<ReturnType<typeof listActiveOfferingUniversityOptions>>;
  awardingUniversities: Array<{ id: string; name: string; code: string }>;
  campusLabel: string;
  timeZone: string | null;
};

export type ApplicationsFilterChromeActionResult =
  | { ok: true; chrome: ApplicationsFilterChrome }
  | { ok: false; message: string };

/**
 * Deferred Applications filter/create chrome. Kept off the RSC list/search/
 * status-filter critical path so the paginated table can paint first.
 */
export async function loadApplicationsFilterChromeAction(): Promise<ApplicationsFilterChromeActionResult> {
  try {
    const ctx = await requireAdmissionsUser();
    const [openOfferings, offeringUniversities, awardingRows, campus, timeZone] =
      await Promise.all([
        listOpenOfferingsForApplications(),
        listActiveOfferingUniversityOptions(),
        listAwardingUniversities({ status: "ACTIVE" }).catch(() => []),
        getOperationalCampus().catch(() => null),
        getInstitutionTimezone(ctx.session.user.institution_id).catch(() => null),
      ]);
    return {
      ok: true,
      chrome: {
        openOfferings,
        offeringUniversities,
        awardingUniversities: awardingRows.map((row) => ({
          id: row.id,
          name: row.name,
          code: row.code,
        })),
        campusLabel: campus?.name ?? "",
        timeZone,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.safeMessage
        : "Application filters could not be loaded.",
    };
  }
}
