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
import {
  getInstitutionAdmissionCycles,
  getInstitutionAdmissionIntakes,
  getInstitutionProgrammes,
} from "@/server/services/admissions/reference-data";
import type { AdmissionCycle, AdmissionIntake } from "@/types/admissions";

export type ApplicationsFilterChrome = {
  cycles: AdmissionCycle[];
  intakes: AdmissionIntake[];
  programmes: Array<{ id: string; code: string; name: string }>;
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
 * Includes academic filter option lists (cycles/intakes/programmes) when those
 * were not required for the active URL scope on the server render.
 */
export async function loadApplicationsFilterChromeAction(): Promise<ApplicationsFilterChromeActionResult> {
  try {
    const ctx = await requireAdmissionsUser();
    const institutionId = ctx.session.user.institution_id;
    const [
      cycleRows,
      intakeRows,
      programmeRows,
      openOfferings,
      offeringUniversities,
      awardingRows,
      campus,
      timeZone,
    ] = await Promise.all([
      getInstitutionAdmissionCycles(institutionId),
      getInstitutionAdmissionIntakes(institutionId),
      getInstitutionProgrammes(institutionId),
      listOpenOfferingsForApplications(),
      listActiveOfferingUniversityOptions(),
      listAwardingUniversities({ status: "ACTIVE" }).catch(() => []),
      getOperationalCampus().catch(() => null),
      getInstitutionTimezone(institutionId).catch(() => null),
    ]);
    return {
      ok: true,
      chrome: {
        cycles: cycleRows,
        intakes: intakeRows,
        programmes: programmeRows,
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
