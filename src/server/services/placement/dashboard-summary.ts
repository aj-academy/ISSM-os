import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { listStudentOwnPlacementAssessments } from "@/server/services/placement/assessments";
import { listPlacementCompanies } from "@/server/services/placement/companies";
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
  drivesOpen: number;
  drivesInProgress: number;
  drivesRegistrationClosed: number;
  drivesDraft: number;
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

const emptyStaff: PlacementStaffSummary = {
  companyTotal: 0,
  companyActive: 0,
  drivesOpen: 0,
  drivesInProgress: 0,
  drivesRegistrationClosed: 0,
  drivesDraft: 0,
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

export async function getPlacementStaffSummary(): Promise<PlacementStaffSummary> {
  if (!isPublicSupabaseConfigured()) {
    return { ...emptyStaff, loadError: "Database is not configured." };
  }
  try {
    const [allCompanies, activeCompanies, open, inProgress, registrationClosed, draft] =
      await Promise.all([
        listPlacementCompanies({ page: 1, pageSize: 1, search: "", status: "ALL" }),
        listPlacementCompanies({ page: 1, pageSize: 1, search: "", status: "ACTIVE" }),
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
      companyTotal: allCompanies.total,
      companyActive: activeCompanies.total,
      drivesOpen: open.total,
      drivesInProgress: inProgress.total,
      drivesRegistrationClosed: registrationClosed.total,
      drivesDraft: draft.total,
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
