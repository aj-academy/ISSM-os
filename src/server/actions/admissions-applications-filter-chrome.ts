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
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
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
    const supabase = await createAuthenticatedServerClient();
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
      supabase
        .from("admission_cycles")
        .select(
          "id, institution_id, code, name, academic_year_label, starts_on, ends_on, status, created_at, updated_at, created_by, updated_by",
        )
        .eq("institution_id", institutionId)
        .neq("status", "ARCHIVED")
        .order("starts_on", { ascending: false }),
      supabase
        .from("admission_intakes")
        .select(
          "id, institution_id, admission_cycle_id, code, name, starts_on, ends_on, status, created_at, updated_at, created_by, updated_by",
        )
        .eq("institution_id", institutionId)
        .neq("status", "ARCHIVED")
        .order("starts_on", { ascending: false }),
      supabase
        .from("programmes")
        .select("id, code, name")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .order("code"),
      listOpenOfferingsForApplications(),
      listActiveOfferingUniversityOptions(),
      listAwardingUniversities({ status: "ACTIVE" }).catch(() => []),
      getOperationalCampus().catch(() => null),
      getInstitutionTimezone(institutionId).catch(() => null),
    ]);
    if (cycleRows.error || intakeRows.error || programmeRows.error) {
      return { ok: false, message: "Application filters could not be loaded." };
    }
    return {
      ok: true,
      chrome: {
        cycles: (cycleRows.data ?? []) as AdmissionCycle[],
        intakes: (intakeRows.data ?? []) as AdmissionIntake[],
        programmes: (programmeRows.data ?? []) as Array<{ id: string; code: string; name: string }>,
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
