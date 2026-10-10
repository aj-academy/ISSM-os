"use server";

import { revalidatePath } from "next/cache";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  placementCompaniesPaths,
  placementDriveChildPaths,
  placementDrivesPaths,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_SELECTION_STATUS,
  PLACEMENTS_OFFERS,
} from "@/lib/placement/paths";
import {
  createPlacementCompany,
  setPlacementCompanyStatus,
  updatePlacementCompany,
} from "@/server/services/placement/companies";
import {
  cancelPlacementDrive,
  closePlacementDriveRegistration,
  completePlacementDrive,
  createPlacementDrive,
  openPlacementDrive,
  startPlacementDrive,
  updateDraftPlacementDrive,
  updatePlacementDriveAudience,
  type PlacementJdPdfUpload,
} from "@/server/services/placement/drives";
import {
  getStaffPlacementJdPdfSignedUrl,
  getStudentPlacementJdPdfSignedUrl,
} from "@/server/services/placement/jd-documents";
import {
  applyCompanyFormPlacementDrive,
  respondToPlacementDrive,
} from "@/server/services/placement/registrations";
import {
  generatePlacementEligibilitySnapshot,
  savePlacementEligibilityRule,
} from "@/server/services/placement/eligibility";
import { markPlacementDriveAttendance } from "@/server/services/placement/attendance";
import {
  bulkImportPlacementAssessmentResults,
  createPlacementAssessment,
  generatePlacementAssessmentParticipants,
  transitionPlacementAssessment,
  updatePlacementAssessmentDraft,
  upsertPlacementAssessmentResult,
} from "@/server/services/placement/assessments";
import {
  bulkImportPlacementSelectionDecisions,
  createPlacementSelectionStage,
  generatePlacementSelectionCandidates,
  transitionPlacementSelectionStage,
  movePlacementSelectionStage,
  updatePlacementSelectionStageDraft,
  upsertPlacementSelectionDecision,
} from "@/server/services/placement/selection-stages";
import {
  bulkSchedulePlacementInterviewAppointments,
  cancelPlacementInterviewAppointment,
  correctPlacementInterviewAttendance,
  createPlacementInterviewSession,
  deletePlacementInterviewPanelist,
  deletePlacementInterviewSessionDraft,
  markPlacementInterviewAttendance,
  reschedulePlacementInterviewAppointment,
  schedulePlacementInterviewAppointment,
  transitionPlacementInterviewSession,
  updatePlacementInterviewSessionDraft,
  upsertPlacementInterviewFeedback,
  upsertPlacementInterviewPanelist,
} from "@/server/services/placement/interviews";
import {
  correctPlacementFinalSelectionResult,
  createOrGetPlacementFinalSelection,
  deletePlacementFinalSelectionResult,
  transitionPlacementFinalSelection,
  upsertPlacementFinalSelectionResult,
} from "@/server/services/placement/final-selection";
import {
  acceptOwnPlacementOffer,
  correctPlacementOffer,
  createPlacementOffer,
  declineOwnPlacementOffer,
  recordPlacementOfferDecision,
  transitionPlacementOffer,
  updatePlacementOfferDraft,
} from "@/server/services/placement/offers";
import {
  attachPlacementOfferLetter,
  getPlacementOfferLetterSignedUrl,
  markPlacementOfferLetterReceived,
} from "@/server/services/placement/offer-letters";
import {
  correctPlacementJoining,
  createPlacementJoining,
  finalizePlacementJoiningJoined,
  finalizePlacementJoiningNotJoined,
  updatePlacementJoiningAwaiting,
} from "@/server/services/placement/joinings";
import {
  addPlacementDriveParticipant,
  includePlacementCandidate,
  searchPlacementAcademicStudents,
} from "@/server/services/placement/candidate-pool";
import {
  assignPlacementStudentCampus,
  assignPlacementStudentHouse,
  assignPlacementStudentMentor,
  confirmPlacementStudentImport,
  fetchPlacementStudentsFromAcademics,
  listPlacementStudentDataset,
  previewPlacementStudentImport,
  savePlacementStudentData,
  searchPlacementStudentsForEntry,
} from "@/server/services/placement/student-dataset";
import {
  createPlacementMentor,
  ensureInitialPlacementMentors,
  listPlacementMentors,
  renamePlacementMentor,
  setPlacementMentorStatus,
} from "@/server/services/placement/mentors";
import { placementImportResultMessage } from "@/lib/placement/student-dataset";
import type {
  PlacementCampus,
  PlacementHouse,
  PlacementMentorStatus,
  PlacementQualificationInput,
} from "@/lib/placement/student-dataset";

export type PlacementActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export type PlacementParticipantActionResult = PlacementActionResult & {
  saved?: number;
  failed?: number;
  already?: number;
  failedIds?: string[];
};

export type PlacementCompanyActionResult = PlacementActionResult;

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

function revalidateAll(paths: string[]) {
  for (const path of paths) {
    revalidatePath(path);
  }
}

async function run(
  label: string,
  work: () => Promise<unknown>,
  paths: string[],
): Promise<PlacementActionResult> {
  try {
    await work();
    revalidateAll(paths);
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createPlacementCompanyAction(formData: FormData) {
  return run(
    "Company created.",
    () => createPlacementCompany(formObject(formData), String(formData.get("institutionId") ?? "")),
    placementCompaniesPaths(),
  );
}

export async function updatePlacementCompanyAction(formData: FormData) {
  return run(
    "Company updated.",
    () => updatePlacementCompany(String(formData.get("id")), formObject(formData)),
    placementCompaniesPaths(),
  );
}

export async function setPlacementCompanyStatusAction(formData: FormData) {
  return run(
    "Company status updated.",
    () => setPlacementCompanyStatus(formObject(formData)),
    placementCompaniesPaths(),
  );
}

async function readOptionalJdPdf(formData: FormData): Promise<PlacementJdPdfUpload | null> {
  const file = formData.get("jdPdf");
  if (!(file instanceof File) || file.size === 0) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  return {
    fileName: file.name,
    mimeType: file.type || "application/pdf",
    byteSize: file.size,
    bytes,
  };
}

function driveFormFields(formData: FormData) {
  const raw = formObject(formData) as Record<string, FormDataEntryValue>;
  delete raw.jdPdf;
  return raw;
}

export async function createPlacementDriveAction(formData: FormData): Promise<PlacementActionResult> {
  try {
    const jdPdf = await readOptionalJdPdf(formData);
    const row = await createPlacementDrive(
      driveFormFields(formData),
      String(formData.get("institutionId") ?? ""),
      jdPdf,
    );
    revalidateAll(placementDrivesPaths());
    return { ok: true, message: "Requirement created and opened.", id: row.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement drive create action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function updateDraftPlacementDriveAction(formData: FormData): Promise<PlacementActionResult> {
  try {
    const jdPdf = await readOptionalJdPdf(formData);
    await updateDraftPlacementDrive(String(formData.get("id")), driveFormFields(formData), jdPdf);
    revalidateAll(placementDrivesPaths());
    return { ok: true, message: "Requirement updated." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement drive update action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function getStaffPlacementJdPdfUrlAction(formData: FormData): Promise<PlacementActionResult & { url?: string }> {
  try {
    const result = await getStaffPlacementJdPdfSignedUrl(String(formData.get("driveId") ?? ""));
    return { ok: true, message: "JD PDF ready.", url: result.url };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function getStudentPlacementJdPdfUrlAction(formData: FormData): Promise<PlacementActionResult & { url?: string }> {
  try {
    const result = await getStudentPlacementJdPdfSignedUrl(String(formData.get("driveId") ?? ""));
    return { ok: true, message: "JD PDF ready.", url: result.url };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function updatePlacementDriveAudienceAction(formData: FormData) {
  const driveId = String(formData.get("id") ?? "");
  return run(
    "Application audience updated.",
    () => updatePlacementDriveAudience(driveId, String(formData.get("applicationAudience") ?? "")),
    placementDriveChildPaths(driveId, "eligibility"),
  );
}

export async function openPlacementDriveAction(formData: FormData) {
  return run("Drive opened for registration.", () => openPlacementDrive(formObject(formData)), placementDrivesPaths());
}

export async function closePlacementDriveRegistrationAction(formData: FormData) {
  return run(
    "Drive registration closed.",
    () => closePlacementDriveRegistration(formObject(formData)),
    placementDrivesPaths(),
  );
}

export async function startPlacementDriveAction(formData: FormData) {
  return run("Drive marked in progress.", () => startPlacementDrive(formObject(formData)), placementDrivesPaths());
}

export async function completePlacementDriveAction(formData: FormData) {
  return run("Drive completed.", () => completePlacementDrive(formObject(formData)), placementDrivesPaths());
}

export async function cancelPlacementDriveAction(formData: FormData) {
  return run("Drive cancelled.", () => cancelPlacementDrive(formObject(formData)), placementDrivesPaths());
}

function eligibilityFormObject(formData: FormData) {
  return {
    driveId: String(formData.get("driveId") ?? ""),
    programmeIds: formData.getAll("programmeIds").map(String),
    batchIds: formData.getAll("batchIds").map(String),
    semesterIds: formData.getAll("semesterIds").map(String),
    sectionIds: formData.getAll("sectionIds").map(String),
    specializationIds: formData.getAll("specializationIds").map(String),
  };
}

export async function savePlacementEligibilityRuleAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Eligibility rules saved.",
    () => savePlacementEligibilityRule(eligibilityFormObject(formData)),
    placementDriveChildPaths(driveId, "eligibility"),
  );
}

export async function generatePlacementEligibilitySnapshotAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Eligibility snapshot generated.",
    () => generatePlacementEligibilitySnapshot({ driveId }),
    placementDriveChildPaths(driveId, "eligibility"),
  );
}

export async function markPlacementDriveAttendanceAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Attendance saved.",
    () =>
      markPlacementDriveAttendance({
        driveId,
        studentId: String(formData.get("studentId") ?? ""),
        status: String(formData.get("status") ?? ""),
        reason: formData.get("reason"),
        remarks: formData.get("remarks"),
      }),
    [
      ...placementDriveChildPaths(driveId, "attendance"),
      ...placementDriveChildPaths(driveId, "registrations"),
    ],
  );
}

export async function searchPlacementAcademicStudentsAction(formData: FormData) {
  try {
    const students = await searchPlacementAcademicStudents(String(formData.get("query") ?? ""));
    return { ok: true as const, students };
  } catch (error) {
    logger.error("Placement student search action failed", { error });
    return { ok: false as const, message: "Students could not be searched.", students: [] };
  }
}

export async function includePlacementCandidateAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  const studentIds = formData.getAll("studentId").map(String).filter(Boolean);
  return run(
    "Added to candidate pool.",
    async () => {
      for (const studentId of studentIds) {
        await includePlacementCandidate({ driveId, studentId });
      }
    },
    [
      ...placementDriveChildPaths(driveId, "eligibility"),
      ...placementDriveChildPaths(driveId, "registrations"),
    ],
  );
}

export async function addPlacementDriveParticipantAction(
  formData: FormData,
): Promise<PlacementParticipantActionResult> {
  const driveId = String(formData.get("driveId") ?? "");
  const studentIds = [...new Set(formData.getAll("studentId").map(String).filter(Boolean))];
  if (studentIds.length === 0) {
    return { ok: false as const, message: "Select a student.", saved: 0, failed: 0, already: 0, failedIds: [] };
  }

  let saved = 0;
  let failed = 0;
  let already = 0;
  const failedIds: string[] = [];
  let lastError = "";

  for (const studentId of studentIds) {
    try {
      await addPlacementDriveParticipant({ driveId, studentId });
      saved += 1;
    } catch (error) {
      if (isAppError(error) && error.safeMessage === "Student is already participating.") {
        already += 1;
        continue;
      }
      failed += 1;
      failedIds.push(studentId);
      const safe = toSafeClientError(error);
      lastError = safe.message;
      if (safe.code === "INTERNAL_ERROR") {
        logger.error("Placement participant action failed", { label: "addPlacementDriveParticipant" });
      }
    }
  }

  // Refresh after successes and after eligibility failures so a stale Candidates roster reconciles.
  if (saved + already + failed > 0) {
    revalidateAll(placementDriveChildPaths(driveId, "registrations"));
  }

  if (failed === 0) {
    if (saved === 0 && already > 0) {
      return {
        ok: true as const,
        message:
          already === 1
            ? "Student is already participating."
            : "Selected students are already participating.",
        saved,
        failed,
        already,
        failedIds,
      };
    }
    return {
      ok: true as const,
      message:
        saved === 1 ? "Student is participating." : `${saved} students are participating.`,
      saved,
      failed,
      already,
      failedIds,
    };
  }

  if (saved + already === 0) {
    return {
      ok: false as const,
      message: lastError || "Students could not be marked participating.",
      saved,
      failed,
      already,
      failedIds,
    };
  }

  return {
    ok: false as const,
    message: `Successfully marked: ${saved}\nFailed: ${failed}`,
    saved,
    failed,
    already,
    failedIds,
  };
}

export async function respondToPlacementDriveAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  const response = String(formData.get("response") ?? "");
  try {
    await respondToPlacementDrive({ driveId, response });
    revalidateAll([PLACEMENTS_MY_DRIVES, ...placementDrivesPaths()]);
    return { ok: true as const, message: "Your response was recorded." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement registration action failed");
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function applyCompanyFormPlacementDriveAction(formData: FormData): Promise<
  PlacementActionResult & { companyApplicationUrl?: string; companyFormOpenedAt?: string | null }
> {
  const driveId = String(formData.get("driveId") ?? "");
  try {
    const result = await applyCompanyFormPlacementDrive(driveId);
    revalidateAll([PLACEMENTS_MY_DRIVES, `${PLACEMENTS_MY_DRIVES}/${driveId}`, ...placementDrivesPaths()]);
    return {
      ok: true,
      message: "Continue to the company application form.",
      companyApplicationUrl: result.companyApplicationUrl,
      companyFormOpenedAt: result.companyFormOpenedAt,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement company-form apply failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createPlacementAssessmentAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Assessment created.",
    () => createPlacementAssessment(formObject(formData)),
    placementDriveChildPaths(driveId, "assessments"),
  );
}

export async function updatePlacementAssessmentDraftAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Draft assessment updated.",
    () => updatePlacementAssessmentDraft(formObject(formData)),
    placementDriveChildPaths(driveId, "assessments"),
  );
}

export async function transitionPlacementAssessmentAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Assessment status updated.",
    () =>
      transitionPlacementAssessment({
        id: String(formData.get("id") ?? ""),
        expectedStatus: String(formData.get("expectedStatus") ?? ""),
        nextStatus: String(formData.get("nextStatus") ?? ""),
        reason: formData.get("reason"),
      }),
    [...placementDriveChildPaths(driveId, "assessments"), PLACEMENTS_MY_ASSESSMENTS],
  );
}

export async function generatePlacementAssessmentParticipantsAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Participants generated.",
    () =>
      generatePlacementAssessmentParticipants({
        assessmentId: String(formData.get("assessmentId") ?? ""),
        source: String(formData.get("source") ?? ""),
      }),
    placementDriveChildPaths(driveId, "assessments"),
  );
}

export async function upsertPlacementAssessmentResultAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Result saved.",
    () =>
      upsertPlacementAssessmentResult({
        assessmentId: String(formData.get("assessmentId") ?? ""),
        studentId: String(formData.get("studentId") ?? ""),
        score: formData.get("score"),
        outcome: String(formData.get("outcome") ?? ""),
        reason: formData.get("reason"),
      }),
    placementDriveChildPaths(driveId, "assessments"),
  );
}

export type PlacementAssessmentImportActionResult =
  | {
      ok: true;
      message: string;
      imported: number;
      failed: number;
      errors: Array<{ row: number; message: string }>;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export async function bulkImportPlacementAssessmentResultsAction(
  formData: FormData,
): Promise<PlacementAssessmentImportActionResult> {
  const driveId = String(formData.get("driveId") ?? "");
  const assessmentId = String(formData.get("assessmentId") ?? "");
  const csvText = String(formData.get("csvText") ?? "");
  try {
    const summary = await bulkImportPlacementAssessmentResults(assessmentId, csvText);
    revalidateAll(placementDriveChildPaths(driveId, "assessments"));
    return {
      ok: true,
      message: `Imported ${summary.imported} result${summary.imported === 1 ? "" : "s"}${
        summary.failed > 0 ? `, ${summary.failed} failed` : ""
      }.`,
      imported: summary.imported,
      failed: summary.failed,
      errors: summary.errors,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement assessment import action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createPlacementSelectionStageAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  try {
    const stage = await createPlacementSelectionStage(formObject(formData));
    revalidateAll(placementDriveChildPaths(driveId, "selection-stages"));
    return { ok: true as const, message: "Selection stage created.", id: stage.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement action failed", { label: "Selection stage created." });
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function updatePlacementSelectionStageDraftAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Draft selection stage updated.",
    () => updatePlacementSelectionStageDraft(formObject(formData)),
    placementDriveChildPaths(driveId, "selection-stages"),
  );
}

export async function movePlacementSelectionStageAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  const direction = formData.get("direction") === "down" ? "down" : "up";
  return run(
    "Round order updated.",
    () => movePlacementSelectionStage(String(formData.get("id") ?? ""), direction),
    placementDriveChildPaths(driveId, "selection-stages"),
  );
}

export async function transitionPlacementSelectionStageAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Selection stage status updated.",
    () =>
      transitionPlacementSelectionStage({
        id: String(formData.get("id") ?? ""),
        expectedStatus: String(formData.get("expectedStatus") ?? ""),
        nextStatus: String(formData.get("nextStatus") ?? ""),
        reason: formData.get("reason"),
      }),
    [
      ...placementDriveChildPaths(driveId, "selection-stages"),
      PLACEMENTS_MY_SELECTION_STATUS,
    ],
  );
}

export async function generatePlacementSelectionCandidatesAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Candidates generated.",
    () =>
      generatePlacementSelectionCandidates({
        stageId: String(formData.get("stageId") ?? ""),
        source: String(formData.get("source") ?? ""),
        sourceRefId: formData.get("sourceRefId"),
      }),
    placementDriveChildPaths(driveId, "selection-stages"),
  );
}

export async function upsertPlacementSelectionDecisionAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Decision saved.",
    () =>
      upsertPlacementSelectionDecision({
        stageId: String(formData.get("stageId") ?? ""),
        studentId: String(formData.get("studentId") ?? ""),
        decision: String(formData.get("decision") ?? ""),
        remarks: formData.get("remarks"),
        reason: formData.get("reason"),
        gdGroupCode: formData.get("gdGroupCode"),
        ensureCompanyShortlist: formData.get("ensureCompanyShortlist"),
      }),
    [
      ...placementDriveChildPaths(driveId, "selection-stages"),
      ...placementDriveChildPaths(driveId, "final-selection"),
    ],
  );
}

export type PlacementSelectionImportActionResult =
  | {
      ok: true;
      message: string;
      imported: number;
      failed: number;
      errors: Array<{ row: number; message: string }>;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export async function bulkImportPlacementSelectionDecisionsAction(
  formData: FormData,
): Promise<PlacementSelectionImportActionResult> {
  const driveId = String(formData.get("driveId") ?? "");
  const stageId = String(formData.get("stageId") ?? "");
  const csvText = String(formData.get("csvText") ?? "");
  const allowCompanyShortlist =
    String(formData.get("allowCompanyShortlist") ?? "") === "true" ||
    String(formData.get("allowCompanyShortlist") ?? "") === "on";
  try {
    const summary = await bulkImportPlacementSelectionDecisions(stageId, csvText, {
      allowCompanyShortlist,
    });
    revalidateAll([
      ...placementDriveChildPaths(driveId, "selection-stages"),
      ...placementDriveChildPaths(driveId, "final-selection"),
    ]);
    return {
      ok: true,
      message: `Imported ${summary.imported} decision${summary.imported === 1 ? "" : "s"}${
        summary.failed > 0 ? `, ${summary.failed} failed` : ""
      }.`,
      imported: summary.imported,
      failed: summary.failed,
      errors: summary.errors,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement selection import action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function interviewPaths(driveId: string) {
  return placementDriveChildPaths(driveId, "interviews");
}

export async function createPlacementInterviewSessionAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Interview session created.",
    () => createPlacementInterviewSession(formObject(formData)),
    interviewPaths(driveId),
  );
}

export async function updatePlacementInterviewSessionDraftAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Draft interview session updated.",
    () => updatePlacementInterviewSessionDraft(formObject(formData)),
    interviewPaths(driveId),
  );
}

export async function transitionPlacementInterviewSessionAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Interview session status updated.",
    () =>
      transitionPlacementInterviewSession({
        id: String(formData.get("id") ?? ""),
        expectedStatus: String(formData.get("expectedStatus") ?? ""),
        nextStatus: String(formData.get("nextStatus") ?? ""),
        reason: formData.get("reason"),
      }),
    interviewPaths(driveId),
  );
}

export async function deletePlacementInterviewSessionDraftAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Draft interview session deleted.",
    () => deletePlacementInterviewSessionDraft(String(formData.get("id") ?? "")),
    interviewPaths(driveId),
  );
}

export async function upsertPlacementInterviewPanelistAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Panelist saved.",
    () => upsertPlacementInterviewPanelist(formObject(formData)),
    interviewPaths(driveId),
  );
}

export async function deletePlacementInterviewPanelistAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Panelist removed.",
    () => deletePlacementInterviewPanelist(String(formData.get("id") ?? "")),
    interviewPaths(driveId),
  );
}

export async function schedulePlacementInterviewAppointmentAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Candidate scheduled for interview.",
    () => schedulePlacementInterviewAppointment(formObject(formData)),
    interviewPaths(driveId),
  );
}

export async function bulkSchedulePlacementInterviewAppointmentsAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  const sessionId = String(formData.get("sessionId") ?? "");
  try {
    const summary = await bulkSchedulePlacementInterviewAppointments(sessionId);
    revalidateAll(interviewPaths(driveId));
    return {
      ok: true as const,
      message: `Scheduled ${summary.generated} candidate${summary.generated === 1 ? "" : "s"}.`,
      generated: summary.generated,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement interview bulk schedule action failed");
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function reschedulePlacementInterviewAppointmentAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Interview appointment rescheduled.",
    () => reschedulePlacementInterviewAppointment(formObject(formData)),
    interviewPaths(driveId),
  );
}

export async function cancelPlacementInterviewAppointmentAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Interview appointment cancelled.",
    () => cancelPlacementInterviewAppointment(formObject(formData)),
    interviewPaths(driveId),
  );
}

export async function markPlacementInterviewAttendanceAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Interview attendance updated.",
    () =>
      markPlacementInterviewAttendance({
        appointmentId: String(formData.get("appointmentId") ?? ""),
        status: String(formData.get("status") ?? ""),
      }),
    interviewPaths(driveId),
  );
}

export async function correctPlacementInterviewAttendanceAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Interview attendance corrected.",
    () => correctPlacementInterviewAttendance(formObject(formData)),
    interviewPaths(driveId),
  );
}

export async function upsertPlacementInterviewFeedbackAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Interview feedback saved.",
    () => upsertPlacementInterviewFeedback(formObject(formData)),
    interviewPaths(driveId),
  );
}

function finalSelectionPaths(driveId: string) {
  return placementDriveChildPaths(driveId, "final-selection");
}

export async function createOrGetPlacementFinalSelectionAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Final selection ready.",
    () => createOrGetPlacementFinalSelection(driveId),
    finalSelectionPaths(driveId),
  );
}

export async function transitionPlacementFinalSelectionAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Final selection status updated.",
    () =>
      transitionPlacementFinalSelection({
        id: String(formData.get("id") ?? ""),
        expectedStatus: String(formData.get("expectedStatus") ?? ""),
        nextStatus: String(formData.get("nextStatus") ?? ""),
        reason: formData.get("reason"),
      }),
    finalSelectionPaths(driveId),
  );
}

export async function upsertPlacementFinalSelectionResultAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Final selection result saved.",
    () => upsertPlacementFinalSelectionResult(formObject(formData)),
    finalSelectionPaths(driveId),
  );
}

export async function deletePlacementFinalSelectionResultAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Final selection result removed.",
    () => deletePlacementFinalSelectionResult(String(formData.get("resultId") ?? "")),
    finalSelectionPaths(driveId),
  );
}

export async function correctPlacementFinalSelectionResultAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Final selection result corrected.",
    () => correctPlacementFinalSelectionResult(formObject(formData)),
    finalSelectionPaths(driveId),
  );
}

// ---------------------------------------------------------------------------
// Phase 10 — Placement Offer actions
// ---------------------------------------------------------------------------

function offerPaths(driveId: string) {
  return [...placementDriveChildPaths(driveId, "offers"), PLACEMENTS_OFFERS, PLACEMENTS_DASHBOARD];
}

export async function createPlacementOfferAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Placement offer created.",
    () => createPlacementOffer(formObject(formData)),
    offerPaths(driveId),
  );
}

export async function updatePlacementOfferDraftAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Draft offer updated.",
    () => updatePlacementOfferDraft(formObject(formData)),
    offerPaths(driveId),
  );
}

export async function transitionPlacementOfferAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Offer status updated.",
    () =>
      transitionPlacementOffer({
        id: String(formData.get("id") ?? ""),
        expectedStatus: String(formData.get("expectedStatus") ?? ""),
        nextStatus: String(formData.get("nextStatus") ?? ""),
        reason: formData.get("reason"),
      }),
    offerPaths(driveId),
  );
}

export async function correctPlacementOfferAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Offer corrected.",
    () => correctPlacementOffer(formObject(formData)),
    offerPaths(driveId),
  );
}

export async function recordPlacementOfferDecisionAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  const decision = String(formData.get("decision") ?? "").toUpperCase();
  const message =
    decision === "DECLINED" ? "Offer declined recorded." : "Offer accepted recorded.";
  return run(
    message,
    () => recordPlacementOfferDecision(formObject(formData)),
    offerPaths(driveId),
  );
}

/** Student accept is disabled — always FORBIDDEN (UI + service + RPC). */
export async function acceptOwnPlacementOfferAction(formData: FormData) {
  const offerId = String(formData.get("offerId") ?? "");
  try {
    await acceptOwnPlacementOffer(offerId);
    return { ok: true as const, message: "Offer accepted." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Accept placement offer action failed");
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

/** Student decline is disabled — always FORBIDDEN (UI + service + RPC). */
export async function declineOwnPlacementOfferAction(formData: FormData) {
  try {
    await declineOwnPlacementOffer(formObject(formData));
    return { ok: true as const, message: "Offer declined." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Decline placement offer action failed");
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

// ---------------------------------------------------------------------------
// Phase 11 — Placement Joining actions
// ---------------------------------------------------------------------------

function joiningPaths(driveId: string) {
  return [...placementDriveChildPaths(driveId, "joining"), PLACEMENTS_OFFERS, PLACEMENTS_DASHBOARD];
}

export async function createPlacementJoiningAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Joining record created.",
    () => createPlacementJoining(formObject(formData)),
    joiningPaths(driveId),
  );
}

export async function updatePlacementJoiningAwaitingAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Joining record updated.",
    () => updatePlacementJoiningAwaiting(formObject(formData)),
    joiningPaths(driveId),
  );
}

export async function finalizePlacementJoiningJoinedAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Joining finalized as Joined.",
    () => finalizePlacementJoiningJoined(formObject(formData)),
    joiningPaths(driveId),
  );
}

export async function finalizePlacementJoiningNotJoinedAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Joining finalized as Not Joined.",
    () => finalizePlacementJoiningNotJoined(formObject(formData)),
    joiningPaths(driveId),
  );
}

export async function correctPlacementJoiningAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Joining record corrected.",
    () => correctPlacementJoining(formObject(formData)),
    joiningPaths(driveId),
  );
}

export async function listPlacementStudentDatasetAction() {
  try {
    const students = await listPlacementStudentDataset();
    return { ok: true as const, students };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message, students: [] };
  }
}

export async function fetchPlacementStudentsFromAcademicsAction() {
  try {
    const result = await fetchPlacementStudentsFromAcademics();
    revalidatePath("/placements/student-data");
    const message = result.linked > 0 ? `${result.linked} students added` : "No new students found";
    return { ok: true as const, message, campus: result.campus };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message, campus: null };
  }
}

export async function assignPlacementStudentCampusAction(studentIds: string[], campus: PlacementCampus) {
  try {
    await assignPlacementStudentCampus(studentIds, campus);
    revalidatePath("/placements/student-data");
    return { ok: true as const, message: "Campus updated" };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function assignPlacementStudentHouseAction(
  studentIds: string[],
  house: PlacementHouse | null,
) {
  try {
    const result = await assignPlacementStudentHouse(studentIds, house);
    revalidatePath("/placements/student-data");
    if (result.failed > 0) {
      return {
        ok: true as const,
        message: `House updated for ${result.updated}. ${result.failed} could not be updated.`,
        updated: result.updated,
        failed: result.failed,
        failedIds: result.failedIds,
      };
    }
    return {
      ok: true as const,
      message: house == null ? "House cleared" : "House updated",
      updated: result.updated,
      failed: 0,
      failedIds: [] as string[],
    };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function assignPlacementStudentMentorAction(
  studentIds: string[],
  mentorId: string | null,
) {
  try {
    const result = await assignPlacementStudentMentor(studentIds, mentorId);
    revalidatePath("/placements/student-data");
    if (result.failed > 0) {
      return {
        ok: true as const,
        message: `Mentor updated for ${result.updated}. ${result.failed} could not be updated.`,
        updated: result.updated,
        failed: result.failed,
        failedIds: result.failedIds,
      };
    }
    return {
      ok: true as const,
      message: mentorId == null ? "Mentor cleared" : "Mentor updated",
      updated: result.updated,
      failed: 0,
      failedIds: [] as string[],
    };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function listPlacementMentorsAction(options?: { activeOnly?: boolean }) {
  try {
    const mentors = await listPlacementMentors(options);
    return { ok: true as const, mentors };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message, mentors: [] };
  }
}

/** Explicit one-time authorized init. Does not run on list/read paths. */
export async function initializeInitialPlacementMentorsAction() {
  try {
    const result = await ensureInitialPlacementMentors();
    revalidatePath("/placements/student-data");
    if (result.skipped && result.reason === "already_initialized") {
      return {
        ok: true as const,
        message: "Default mentors are already set up for this institution.",
        ...result,
      };
    }
    if (result.created > 0) {
      return {
        ok: true as const,
        message: `${result.created} default mentors added`,
        ...result,
      };
    }
    return {
      ok: true as const,
      message: "No default mentors were added.",
      ...result,
    };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function createPlacementMentorAction(mentorName: string) {
  try {
    const mentor = await createPlacementMentor(mentorName);
    revalidatePath("/placements/student-data");
    return { ok: true as const, message: "Mentor added", mentor };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function renamePlacementMentorAction(mentorId: string, mentorName: string) {
  try {
    const mentor = await renamePlacementMentor(mentorId, mentorName);
    revalidatePath("/placements/student-data");
    return { ok: true as const, message: "Mentor updated", mentor };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function setPlacementMentorStatusAction(mentorId: string, status: PlacementMentorStatus) {
  try {
    const mentor = await setPlacementMentorStatus(mentorId, status);
    revalidatePath("/placements/student-data");
    return {
      ok: true as const,
      message: status === "ACTIVE" ? "Mentor reactivated" : "Mentor deactivated",
      mentor,
    };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function previewPlacementStudentImportAction(formData: FormData) {
  try {
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false as const, message: "Upload a CSV or XLSX file." };
    }
    const mapping = JSON.parse(String(formData.get("mapping") ?? "{}")) as Record<string, string>;
    const result = await previewPlacementStudentImport({
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      mapping,
    });
    return { ok: true as const, ...result };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function confirmPlacementStudentImportAction(importId: string) {
  try {
    const result = await confirmPlacementStudentImport(importId);
    revalidatePath("/placements/student-data");
    return {
      ok: true as const,
      message: placementImportResultMessage(result.imported, result.attention),
      imported: result.imported,
      attention: result.attention,
    };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function savePlacementStudentDataAction(input: {
  studentId: string | null;
  fields: PlacementQualificationInput;
  intent: "add" | "edit";
}) {
  try {
    const result = await savePlacementStudentData(input);
    revalidatePath("/placements/student-data");
    if (result.status === "NEEDS_REVIEW") {
      return { ok: true as const, status: result.status, persisted: false, message: "Select the student." };
    }
    if (result.status === "INVALID") {
      return { ok: true as const, status: result.status, persisted: false, message: "Check the student information." };
    }
    return {
      ok: true as const,
      status: "SAVED" as const,
      persisted: true,
      message: input.intent === "edit" ? "Changes saved" : "Student added",
    };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function searchPlacementStudentsForEntryAction(query: string, campus: PlacementCampus) {
  try {
    const students = await searchPlacementStudentsForEntry(query, campus);
    return { ok: true as const, students };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message, students: [] };
  }
}

// ---------------------------------------------------------------------------
// Offer letter actions
// ---------------------------------------------------------------------------

export async function markPlacementOfferLetterReceivedAction(formData: FormData) {
  try {
    const offerId = String(formData.get("offerId") ?? "");
    const result = await markPlacementOfferLetterReceived(offerId);
    return { ok: true as const, message: "Offer letter marked as received.", receivedAt: result.receivedAt };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function attachPlacementOfferLetterAction(formData: FormData) {
  try {
    const offerId = String(formData.get("offerId") ?? "");
    const file = formData.get("offerLetterFile");
    if (!(file instanceof File) || file.size <= 0) {
      return { ok: false as const, message: "Choose an offer letter file to upload." };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    await attachPlacementOfferLetter({
      offerId,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      byteSize: file.size,
      bytes,
    });
    return { ok: true as const, message: "Offer letter uploaded." };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}

export async function getPlacementOfferLetterSignedUrlAction(formData: FormData): Promise<PlacementActionResult & { url?: string; fileName?: string }> {
  try {
    const offerId = String(formData.get("offerId") ?? "");
    const result = await getPlacementOfferLetterSignedUrl(offerId);
    if (!result) return { ok: false as const, message: "No offer letter file attached." };
    return { ok: true as const, message: "Signed URL ready.", url: result.url, fileName: result.fileName };
  } catch (error) {
    return { ok: false as const, message: toSafeClientError(error).message };
  }
}
