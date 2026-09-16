"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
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

const COMPANIES_PATH = "/academics/super-admin/placement/companies";
const DRIVES_PATH = "/academics/super-admin/placement/drives";

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

async function run(
  label: string,
  work: () => Promise<unknown>,
  path: string,
): Promise<PlacementActionResult> {
  try {
    await work();
    revalidatePath(path);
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
    COMPANIES_PATH,
  );
}

export async function updatePlacementCompanyAction(formData: FormData) {
  return run(
    "Company updated.",
    () => updatePlacementCompany(String(formData.get("id")), formObject(formData)),
    COMPANIES_PATH,
  );
}

export async function setPlacementCompanyStatusAction(formData: FormData) {
  return run("Company status updated.", () => setPlacementCompanyStatus(formObject(formData)), COMPANIES_PATH);
}

export async function createPlacementDriveAction(formData: FormData) {
  return run(
    "Drive created as a draft.",
    () => createPlacementDrive(formObject(formData), String(formData.get("institutionId") ?? "")),
    DRIVES_PATH,
  );
}

export async function updateDraftPlacementDriveAction(formData: FormData) {
  return run(
    "Draft drive updated.",
    () => updateDraftPlacementDrive(String(formData.get("id")), formObject(formData)),
    DRIVES_PATH,
  );
}

export async function openPlacementDriveAction(formData: FormData) {
  return run("Drive opened for registration.", () => openPlacementDrive(formObject(formData)), DRIVES_PATH);
}

export async function closePlacementDriveRegistrationAction(formData: FormData) {
  return run(
    "Drive registration closed.",
    () => closePlacementDriveRegistration(formObject(formData)),
    DRIVES_PATH,
  );
}

export async function startPlacementDriveAction(formData: FormData) {
  return run("Drive marked in progress.", () => startPlacementDrive(formObject(formData)), DRIVES_PATH);
}

export async function completePlacementDriveAction(formData: FormData) {
  return run("Drive completed.", () => completePlacementDrive(formObject(formData)), DRIVES_PATH);
}

export async function cancelPlacementDriveAction(formData: FormData) {
  return run("Drive cancelled.", () => cancelPlacementDrive(formObject(formData)), DRIVES_PATH);
}

function eligibilityPath(driveId: string) {
  return `${DRIVES_PATH}/${driveId}/eligibility`;
}

function attendancePath(driveId: string) {
  return `${DRIVES_PATH}/${driveId}/attendance`;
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
    eligibilityPath(driveId),
  );
}

export async function generatePlacementEligibilitySnapshotAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  return run(
    "Eligibility snapshot generated.",
    () => generatePlacementEligibilitySnapshot({ driveId }),
    eligibilityPath(driveId),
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
    attendancePath(driveId),
  );
}

export async function respondToPlacementDriveAction(formData: FormData) {
  const driveId = String(formData.get("driveId") ?? "");
  const response = String(formData.get("response") ?? "");
  try {
    await respondToPlacementDrive({ driveId, response });
    return { ok: true as const, message: "Your response was recorded." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Placement registration action failed");
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
