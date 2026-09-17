"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  placementCompaniesPaths,
  placementDriveChildPaths,
  placementDrivesPaths,
  PLACEMENTS_MY_DRIVES,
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
} from "@/server/services/placement/drives";
import {
  generatePlacementEligibilitySnapshot,
  savePlacementEligibilityRule,
} from "@/server/services/placement/eligibility";
import { markPlacementDriveAttendance } from "@/server/services/placement/attendance";
import { respondToPlacementDrive } from "@/server/services/placement/registrations";

export type PlacementActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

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

export async function createPlacementDriveAction(formData: FormData) {
  return run(
    "Drive created as a draft.",
    () => createPlacementDrive(formObject(formData), String(formData.get("institutionId") ?? "")),
    placementDrivesPaths(),
  );
}

export async function updateDraftPlacementDriveAction(formData: FormData) {
  return run(
    "Draft drive updated.",
    () => updateDraftPlacementDrive(String(formData.get("id")), formObject(formData)),
    placementDrivesPaths(),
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
    placementDriveChildPaths(driveId, "attendance"),
  );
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
