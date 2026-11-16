"use server";

import { isAppError } from "@/lib/errors/app-error";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import {
  loadBusinessJourneySnapshots,
  presentBusinessJourneyForList,
} from "@/server/services/admissions/business-journey-snapshots";
import type { AdmissionApplicationListItem, AdmissionApplicationStatus } from "@/types/admissions";

export type JourneyEnrichRow = {
  id: string;
  business_round_label: string;
  business_round_id: string | null;
  business_next_action: string;
  business_round_status: string;
};

export type JourneyEnrichResult =
  | { ok: true; rows: JourneyEnrichRow[] }
  | { ok: false; message: string };

const MAX_IDS = 50;

/**
 * Enrich the visible Applications page with Business Journey columns after
 * the paginated table has already painted.
 */
export async function enrichApplicationsJourneyAction(
  applications: Array<{
    id: string;
    status: AdmissionApplicationStatus;
    offeringId: string | null;
  }>,
): Promise<JourneyEnrichResult> {
  try {
    const ctx = await requireAdmissionsUser();
    const sliced = applications.slice(0, MAX_IDS).filter((row) => typeof row.id === "string");
    if (sliced.length === 0) return { ok: true, rows: [] };

    const snapshots = await loadBusinessJourneySnapshots({
      institutionId: ctx.session.user.institution_id,
      applications: sliced.map((row) => ({
        id: row.id,
        status: row.status,
        offeringId: row.offeringId,
      })),
    });

    const rows: JourneyEnrichRow[] = sliced.map((row) => {
      const snap = snapshots.get(row.id);
      const presentation = snap
        ? presentBusinessJourneyForList(snap)
        : {
            currentStage: "—",
            nextAction: "Open application",
            roundId: null,
            roundStatus: "—",
          };
      return {
        id: row.id,
        business_round_label: presentation.currentStage,
        business_round_id: presentation.roundId,
        business_next_action: presentation.nextAction,
        business_round_status: presentation.roundStatus,
      };
    });

    return { ok: true, rows };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error) ? error.safeMessage : "Journey columns could not be loaded.",
    };
  }
}

/** Type guard helper for client state merges. */
export type ApplicationsListRow = Pick<
  AdmissionApplicationListItem,
  | "id"
  | "status"
  | "admission_program_offering_id"
  | "business_round_label"
  | "business_round_id"
  | "business_next_action"
  | "business_round_status"
>;
