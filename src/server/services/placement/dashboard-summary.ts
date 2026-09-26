import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import type { PlacementReportDashboardSummary } from "@/lib/placement/reports-types";
import { listStudentOwnPlacementAssessments } from "@/server/services/placement/assessments";
import { listPlacementDrives } from "@/server/services/placement/drives";
import {
  listStudentEligibleOpenDrives,
  type StudentEligibleDriveRow,
} from "@/server/services/placement/registrations";
import { getPlacementReportDashboardSummary } from "@/server/services/placement/reports";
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

/**
 * Staff dashboard summary — Phase 12 metrics come from the canonical reporting
 * service once; drive lifecycle status counts remain operational P2 overlays.
 */
export async function getPlacementStaffSummary(): Promise<PlacementStaffSummary> {
  if (!isPublicSupabaseConfigured()) {
    return { ...emptyStaff, loadError: "Database is not configured." };
  }
  try {
    const [report, open, inProgress, registrationClosed, draft] = await Promise.all([
      getPlacementReportDashboardSummary(),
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
    ]);

    return {
      companyTotal: report.companies,
      companyActive: report.activeCompanies,
      drivesTotal: report.drives,
      drivesOpen: open.total,
      drivesInProgress: inProgress.total,
      drivesRegistrationClosed: registrationClosed.total,
      drivesDraft: draft.total,
      eligibleParticipation: report.eligibleParticipation,
      registeredParticipation: report.registeredParticipation,
      presentParticipation: report.presentParticipation,
      finalSelectedParticipation: report.finalSelectedParticipation,
      offersIssued: report.offersIssued,
      acceptedOffers: report.acceptedOffers,
      awaitingJoining: report.awaitingJoining,
      joined: report.joined,
      notJoined: report.notJoined,
      uniqueStudentsWithAcceptedOffers: report.uniqueStudentsWithAcceptedOffers,
      uniqueStudentsJoined: report.uniqueStudentsJoined,
      rates: report.rates,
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
