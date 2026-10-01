import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { computePlacementRate } from "@/lib/placement/reports-query";
import type { PlacementReportDashboardSummary } from "@/lib/placement/reports-types";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listStudentOwnPlacementAssessments } from "@/server/services/placement/assessments";
import { listPlacementDrives } from "@/server/services/placement/drives";
import {
  listStudentEligibleOpenDrives,
  type StudentEligibleDriveRow,
} from "@/server/services/placement/registrations";
import { listStudentOwnPlacementSelectionStatus } from "@/server/services/placement/selection-stages";
import type {
  PlacementStudentAssessmentItem,
  PlacementStudentSelectionItem,
} from "@/types/placement";

export type PlacementStaffSummary = {
  companyTotal: number;
  companyActive: number;
  drivesTotal: number;
  drivesOpen: number;
  drivesInProgress: number;
  drivesRegistrationClosed: number;
  drivesDraft: number;
  eligibleParticipation: number;
  registeredParticipation: number;
  presentParticipation: number;
  finalSelectedParticipation: number;
  offersIssued: number;
  acceptedOffers: number;
  awaitingJoining: number;
  joined: number;
  notJoined: number;
  uniqueStudentsWithAcceptedOffers: number;
  uniqueStudentsJoined: number;
  rates: PlacementReportDashboardSummary["rates"];
  loadError?: string;
};

export type PlacementStudentSummary = {
  openEligible: number;
  awaitingResponse: number;
  registered: number;
  notInterested: number;
  opportunities: StudentEligibleDriveRow[];
  assessments: PlacementStudentAssessmentItem[];
  selection: PlacementStudentSelectionItem[];
  loadError?: string;
};

const emptyRates: PlacementReportDashboardSummary["rates"] = {
  offerAcceptanceRate: null,
  joiningConversionRate: null,
  uniqueStudentJoiningRate: null,
  registrationParticipationRate: null,
  attendanceParticipationRate: null,
  finalSelectionConversionRate: null,
};

const emptyStaff: PlacementStaffSummary = {
  companyTotal: 0,
  companyActive: 0,
  drivesTotal: 0,
  drivesOpen: 0,
  drivesInProgress: 0,
  drivesRegistrationClosed: 0,
  drivesDraft: 0,
  eligibleParticipation: 0,
  registeredParticipation: 0,
  presentParticipation: 0,
  finalSelectedParticipation: 0,
  offersIssued: 0,
  acceptedOffers: 0,
  awaitingJoining: 0,
  joined: 0,
  notJoined: 0,
  uniqueStudentsWithAcceptedOffers: 0,
  uniqueStudentsJoined: 0,
  rates: emptyRates,
};

const emptyStudent: PlacementStudentSummary = {
  openEligible: 0,
  awaitingResponse: 0,
  registered: 0,
  notInterested: 0,
  opportunities: [],
  assessments: [],
  selection: [],
};

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

async function countExact(
  supabase: Authed,
  table: string,
  institutionId: string,
  extra?: Record<string, string | null>,
  notNullColumn?: string,
): Promise<number> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let request: any = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId);
  if (extra) {
    for (const [column, value] of Object.entries(extra)) {
      request = value === null ? request.is(column, null) : request.eq(column, value);
    }
  }
  if (notNullColumn) {
    request = request.not(notNullColumn, "is", null);
  }
  const { count, error } = await request;
  if (error) throw error;
  return count ?? 0;
}

/**
 * Staff dashboard summary via head-count / id-only reads.
 * Avoids materializing full institution report facts on every dashboard load.
 */
export async function getPlacementStaffSummary(): Promise<PlacementStaffSummary> {
  if (!isPublicSupabaseConfigured()) {
    return { ...emptyStaff, loadError: "Database is not configured." };
  }
  try {
    const session = await requirePlacementOperator();
    const institutionId = session.user.institution_id;
    const supabase = await createAuthenticatedServerClient();

    const [
      companyTotal,
      companyActive,
      drivesTotal,
      open,
      inProgress,
      registrationClosed,
      draft,
      registeredParticipation,
      presentParticipation,
      finalSelectedParticipation,
      offersIssued,
      acceptedOffers,
      awaitingJoining,
      joined,
      notJoined,
      acceptedStudentRows,
      joinedStudentRows,
      generations,
      eligibleSnapshots,
    ] = await Promise.all([
      countExact(supabase, "placement_companies", institutionId),
      countExact(supabase, "placement_companies", institutionId, { status: "ACTIVE" }),
      countExact(supabase, "placement_drives", institutionId),
      listPlacementDrives({ page: 1, pageSize: 1, search: "", status: "OPEN", companyId: null }),
      listPlacementDrives({
        page: 1,
        pageSize: 1,
        search: "",
        status: "IN_PROGRESS",
        companyId: null,
      }),
      listPlacementDrives({
        page: 1,
        pageSize: 1,
        search: "",
        status: "REGISTRATION_CLOSED",
        companyId: null,
      }),
      listPlacementDrives({ page: 1, pageSize: 1, search: "", status: "DRAFT", companyId: null }),
      countExact(supabase, "placement_registrations", institutionId, { status: "REGISTERED" }),
      countExact(supabase, "placement_drive_attendance", institutionId, { status: "PRESENT" }),
      countExact(supabase, "placement_final_selection_results", institutionId, {
        status: "SELECTED",
      }),
      countExact(supabase, "placement_offers", institutionId, undefined, "published_at"),
      countExact(supabase, "placement_offers", institutionId, { status: "ACCEPTED" }),
      countExact(supabase, "placement_joinings", institutionId, { status: "AWAITING_JOINING" }),
      countExact(supabase, "placement_joinings", institutionId, { status: "JOINED" }),
      countExact(supabase, "placement_joinings", institutionId, { status: "NOT_JOINED" }),
      supabase
        .from("placement_offers")
        .select("student_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACCEPTED")
        .limit(5000),
      supabase
        .from("placement_joinings")
        .select("student_id")
        .eq("institution_id", institutionId)
        .eq("status", "JOINED")
        .limit(5000),
      supabase
        .from("placement_eligibility_generations")
        .select("drive_id, rule_version")
        .eq("institution_id", institutionId)
        .order("rule_version", { ascending: false })
        .limit(5000),
      supabase
        .from("placement_eligibility_snapshots")
        .select("drive_id, student_id, rule_version")
        .eq("institution_id", institutionId)
        .eq("eligible", true)
        .limit(10000),
    ]);

    if (acceptedStudentRows.error) throw acceptedStudentRows.error;
    if (joinedStudentRows.error) throw joinedStudentRows.error;
    if (generations.error) throw generations.error;
    if (eligibleSnapshots.error) throw eligibleSnapshots.error;

    const latestVersionByDrive = new Map<string, number>();
    for (const row of generations.data ?? []) {
      const driveId = String(row.drive_id);
      if (!latestVersionByDrive.has(driveId)) {
        latestVersionByDrive.set(driveId, Number(row.rule_version));
      }
    }

    const eligiblePairs = new Set<string>();
    for (const row of eligibleSnapshots.data ?? []) {
      const driveId = String(row.drive_id);
      const latest = latestVersionByDrive.get(driveId);
      if (latest === undefined || Number(row.rule_version) !== latest) continue;
      eligiblePairs.add(`${driveId}:${row.student_id}`);
    }
    const eligibleParticipation = eligiblePairs.size;

    const uniqueStudentsWithAcceptedOffers = new Set(
      (acceptedStudentRows.data ?? []).map((row) => String(row.student_id)),
    ).size;
    const uniqueStudentsJoined = new Set(
      (joinedStudentRows.data ?? []).map((row) => String(row.student_id)),
    ).size;

    return {
      companyTotal,
      companyActive,
      drivesTotal,
      drivesOpen: open.total,
      drivesInProgress: inProgress.total,
      drivesRegistrationClosed: registrationClosed.total,
      drivesDraft: draft.total,
      eligibleParticipation,
      registeredParticipation,
      presentParticipation,
      finalSelectedParticipation,
      offersIssued,
      acceptedOffers,
      awaitingJoining,
      joined,
      notJoined,
      uniqueStudentsWithAcceptedOffers,
      uniqueStudentsJoined,
      rates: {
        offerAcceptanceRate: computePlacementRate(acceptedOffers, offersIssued),
        joiningConversionRate: computePlacementRate(joined, acceptedOffers),
        uniqueStudentJoiningRate: computePlacementRate(
          uniqueStudentsJoined,
          uniqueStudentsWithAcceptedOffers,
        ),
        registrationParticipationRate: computePlacementRate(
          registeredParticipation,
          eligibleParticipation,
        ),
        attendanceParticipationRate: computePlacementRate(
          presentParticipation,
          registeredParticipation,
        ),
        finalSelectionConversionRate: computePlacementRate(
          finalSelectedParticipation,
          presentParticipation,
        ),
      },
    };
  } catch (error) {
    return {
      ...emptyStaff,
      loadError: isAppError(error) ? error.safeMessage : "Placement summary could not be loaded.",
    };
  }
}

export async function getPlacementStudentSummary(): Promise<PlacementStudentSummary> {
  if (!isPublicSupabaseConfigured()) {
    return { ...emptyStudent, loadError: "Database is not configured." };
  }
  try {
    const [opportunities, assessments, selection] = await Promise.all([
      listStudentEligibleOpenDrives(),
      listStudentOwnPlacementAssessments(),
      listStudentOwnPlacementSelectionStatus(),
    ]);
    return {
      openEligible: opportunities.length,
      awaitingResponse: opportunities.filter((row) => !row.existing_response).length,
      registered: opportunities.filter((row) => row.existing_response === "REGISTERED").length,
      notInterested: opportunities.filter((row) => row.existing_response === "NOT_INTERESTED")
        .length,
      opportunities,
      assessments,
      selection,
    };
  } catch (error) {
    return {
      ...emptyStudent,
      loadError: isAppError(error) ? error.safeMessage : "Your Placement summary could not be loaded.",
    };
  }
}
