"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createInitialEnrolment, progressStudentEnrolment } from "@/server/services/academic-mapping/enrolments";
import {
  createFacultyAssignment,
  endFacultyAssignment,
  reactivateFacultyAssignment,
  updateFacultyAssignment,
} from "@/server/services/academic-mapping/assignments";
import { applyPendingImportMapping } from "@/server/services/academic-mapping/pending-mapping";
import {
  assignFacultyCoordinatorToExistingUser,
  provisionFacultyCoordinator,
} from "@/server/services/academic-mapping/coordinators";
import { assignCoordinatorScope, updateCoordinatorScope } from "@/server/services/academic-mapping/scopes";
import {
  inviteAcademicsStaff,
  removeAcademicsStaffMember,
  resendAcademicsStaffInvitation,
  setAcademicsStaffStatus,
  updateAcademicsStaffMember,
} from "@/server/services/academic-mapping/staff-invite";
import {
  assignAcademicHouseMentor,
  assignSectionClassTeacher,
  assignStudentAcademicHouse,
  closeAcademicHouseMentor,
  closeSectionClassTeacher,
  createAcademicHouse,
  getSectionClassTeacherDetail,
  listCampusAcademicsFaculty,
  listCampusStudentsForHouseAssign,
  listStudentsInAcademicHouse,
  listStudentsInSection,
  setAcademicHouseStatus,
  updateAcademicHouse,
} from "@/server/services/academic-mapping/campus-setup";
import {
  deleteAcademicHouseRecord,
  restoreAcademicHouseRecord,
} from "@/server/services/academic-masters/write";
import {
  assignStudentsAcademicHouse,
  listOwnClassTeacherRosters,
  listOwnMenteeRosters,
} from "@/server/services/academic-mapping/house-and-class-rosters";
import {
  loadSectionFacultyAllocation,
  upsertSectionSubjectFaculty,
} from "@/server/services/academic-mapping/section-faculty-allocation";
import {
  loadFacultyAssignmentsEditorContext,
  type FacultyAssignmentsEditorContext,
} from "@/server/services/academic-mapping/faculty-assignments-editor";
import type { AcademicsStaffScopeInput } from "@/types/academics-staff";
import type {
  AcademicHouseStudentRow,
  CampusFacultyOption,
  FacultyClassTeacherSectionRoster,
  FacultyMenteeRoster,
  HouseAssignableStudentOption,
  SectionClassTeacherDetail,
} from "@/types/academic-campus-setup";
import type { SectionFacultyAllocationContext } from "@/types/section-faculty-allocation";

export type MappingActionResult =
  | {
      ok: true;
      message: string;
      assignmentId?: string;
      outcome?: "INVITATION_CREATED" | "ACCESS_ASSIGNED";
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

async function run(label: string, paths: string[], work: () => Promise<unknown>): Promise<MappingActionResult> {
  try {
    await work();
    for (const path of paths) revalidatePath(path);
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academic mapping action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createEnrolmentAction(formData: FormData) {
  const studentId = String(formData.get("studentProfileId") ?? "");
  return run("Enrolment assigned.", [`/academics/admin/students/${studentId}/academic`, "/academics/coordinator/enrolments"], () =>
    createInitialEnrolment(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function progressEnrolmentAction(formData: FormData) {
  const studentId = String(formData.get("studentProfileId") ?? "");
  return run("Student progressed.", [`/academics/admin/students/${studentId}/academic`, "/academics/coordinator/enrolments"], () =>
    progressStudentEnrolment(formObject(formData)),
  );
}

const ASSIGNMENT_REVALIDATE_PATHS = [
  "/academics/admin/academic",
  "/academics/admin/faculty",
  "/academics/admin/timetable",
  "/academics/admin/mappings",
  "/academics/coordinator/mappings",
  "/academics/admin/scheduling",
  "/academics/coordinator/scheduling",
];

export async function createAssignmentAction(formData: FormData): Promise<MappingActionResult> {
  try {
    const created = await createFacultyAssignment(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    );
    for (const path of ASSIGNMENT_REVALIDATE_PATHS) revalidatePath(path);
    return {
      ok: true,
      message: "Faculty assignment created.",
      assignmentId: created.id,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academic mapping action failed", { label: "Faculty assignment created." });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function updateAssignmentAction(formData: FormData) {
  return run("Faculty assignment updated.", ASSIGNMENT_REVALIDATE_PATHS, () =>
    updateFacultyAssignment(formObject(formData)),
  );
}

export async function endAssignmentAction(formData: FormData) {
  return run("Faculty assignment ended.", ASSIGNMENT_REVALIDATE_PATHS, () =>
    endFacultyAssignment(formObject(formData)),
  );
}

export async function reactivateAssignmentAction(formData: FormData) {
  return run("Faculty assignment reactivated.", ASSIGNMENT_REVALIDATE_PATHS, () =>
    reactivateFacultyAssignment(formObject(formData)),
  );
}

export async function applyPendingMappingAction(formData: FormData) {
  return run("Pending academic mapping applied.", ["/academics/admin/pending-mappings"], () =>
    applyPendingImportMapping(formObject(formData)),
  );
}

export async function assignScopeAction(formData: FormData) {
  return run("Coordinator scope assigned.", ["/academics/admin/scopes"], () =>
    assignCoordinatorScope(formObject(formData)),
  );
}

export async function updateScopeAction(formData: FormData) {
  return run("Coordinator scope updated.", ["/academics/admin/scopes"], () =>
    updateCoordinatorScope(String(formData.get("id")), formObject(formData)),
  );
}

export async function provisionFacultyCoordinatorAction(input: {
  fullName: string;
  email: string;
  phone?: string | null;
}): Promise<MappingActionResult> {
  return run("Faculty Coordinator added successfully.", ["/academics/admin/scopes"], () =>
    provisionFacultyCoordinator(input),
  );
}

export async function assignFacultyCoordinatorAction(userId: string): Promise<MappingActionResult> {
  return run("Faculty Coordinator assigned successfully.", ["/academics/admin/scopes"], () =>
    assignFacultyCoordinatorToExistingUser(userId),
  );
}

export async function inviteAcademicsStaffAction(input: {
  fullName: string;
  email: string;
  phone?: string | null;
  role: string;
  scopes: AcademicsStaffScopeInput[];
}): Promise<MappingActionResult> {
  try {
    const result = await inviteAcademicsStaff(input);
    revalidatePath("/academics/admin/scopes");
    revalidatePath("/academics/admin/faculty");
    if (result.outcome === "ACCESS_ASSIGNED") {
      return {
        ok: true,
        message: "Academics access assigned successfully.",
        outcome: "ACCESS_ASSIGNED",
      };
    }
    return {
      ok: true,
      message: "Invitation created successfully.",
      outcome: "INVITATION_CREATED",
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics staff invite failed");
      if (safe.fieldErrors?.failureCode === "FACULTY_PROFILE_PROVISION_FAILED") {
        return {
          ok: false,
          message: safe.message,
          fieldErrors: safe.fieldErrors,
        };
      }
      if (safe.fieldErrors?.authProvisioned === "true") {
        return {
          ok: false,
          message:
            "The invitation email may already have been sent, but staff access could not be completed. Retry to finish provisioning without creating a duplicate account.",
          fieldErrors: safe.fieldErrors,
        };
      }
      return { ok: false, message: "Unable to create invitation. Please try again." };
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function setAcademicsStaffStatusAction(input: {
  userId: string;
  status: "ACTIVE" | "INACTIVE";
}): Promise<MappingActionResult> {
  return run(
    input.status === "ACTIVE"
      ? "Academics access enabled successfully."
      : "Academics access disabled successfully.",
    ["/academics/admin/scopes", "/academics/admin/faculty"],
    () => setAcademicsStaffStatus(input),
  );
}

export async function updateAcademicsStaffMemberAction(input: {
  userId: string;
  fullName: string;
  phone?: string | null;
}): Promise<MappingActionResult> {
  return run(
    "Staff details updated successfully.",
    ["/academics/admin/scopes", "/academics/admin/faculty"],
    () => updateAcademicsStaffMember(input),
  );
}

export async function removeAcademicsStaffMemberAction(input: {
  userId: string;
  reason: string;
}): Promise<MappingActionResult> {
  return run(
    "Academics staff access removed successfully.",
    ["/academics/admin/scopes", "/academics/admin/faculty"],
    () => removeAcademicsStaffMember(input),
  );
}

export async function resendAcademicsStaffInvitationAction(input: {
  userId: string;
}): Promise<MappingActionResult> {
  return run("Invitation email re-sent.", ["/academics/admin/scopes"], () =>
    resendAcademicsStaffInvitation(input),
  );
}

const SETUP_PATHS = [
  "/academics/admin/academic",
  "/academics/admin/houses",
  "/academics/admin/mentors",
];

function fieldText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function createAcademicHouseAction(formData: FormData): Promise<MappingActionResult> {
  return run("House created.", SETUP_PATHS, () =>
    createAcademicHouse({
      code: fieldText(formData, "code"),
      name: fieldText(formData, "name"),
      displayOrder: fieldText(formData, "displayOrder"),
      clientCampusId: fieldText(formData, "campusId") || null,
    }),
  );
}

export async function updateAcademicHouseAction(formData: FormData): Promise<MappingActionResult> {
  const status = fieldText(formData, "status");
  if (status !== "ACTIVE" && status !== "INACTIVE") {
    return { ok: false, message: "House status must be active or inactive." };
  }
  return run("House updated.", SETUP_PATHS, () =>
    updateAcademicHouse({
      houseId: fieldText(formData, "houseId"),
      name: fieldText(formData, "name"),
      displayOrder: fieldText(formData, "displayOrder"),
      status,
      reason: fieldText(formData, "reason"),
      clientCampusId: fieldText(formData, "campusId") || null,
    }),
  );
}

export async function setAcademicHouseStatusAction(formData: FormData): Promise<MappingActionResult> {
  const status = fieldText(formData, "status");
  if (status !== "ACTIVE" && status !== "INACTIVE") {
    return { ok: false, message: "House status must be active or inactive." };
  }
  return run(status === "INACTIVE" ? "House deactivated." : "House activated.", SETUP_PATHS, () =>
    setAcademicHouseStatus({
      houseId: fieldText(formData, "houseId"),
      status,
      reason: fieldText(formData, "reason"),
      clientCampusId: fieldText(formData, "campusId") || null,
    }),
  );
}

export async function deleteAcademicHouseAction(formData: FormData): Promise<MappingActionResult> {
  return run("Record deleted successfully.", SETUP_PATHS, () =>
    deleteAcademicHouseRecord({
      id: fieldText(formData, "houseId") || fieldText(formData, "id"),
      reason: fieldText(formData, "reason") || null,
      campusId: fieldText(formData, "campusId") || null,
    }),
  );
}

export async function restoreAcademicHouseAction(formData: FormData): Promise<MappingActionResult> {
  return run("Record restored successfully.", SETUP_PATHS, () =>
    restoreAcademicHouseRecord({
      id: fieldText(formData, "houseId") || fieldText(formData, "id"),
      campusId: fieldText(formData, "campusId") || null,
    }),
  );
}

export async function assignAcademicHouseMentorAction(formData: FormData): Promise<MappingActionResult> {
  return run("House mentor updated.", SETUP_PATHS, () =>
    assignAcademicHouseMentor({
      houseId: fieldText(formData, "houseId"),
      facultyUserId: fieldText(formData, "facultyUserId"),
      reason: fieldText(formData, "reason"),
      clientCampusId: fieldText(formData, "campusId") || null,
    }),
  );
}

export async function closeAcademicHouseMentorAction(formData: FormData): Promise<MappingActionResult> {
  return run(
    "Mentorship assignment ended. Faculty profile remains active.",
    [...SETUP_PATHS, "/academics/admin/faculty"],
    () =>
      closeAcademicHouseMentor({
        assignmentId: fieldText(formData, "assignmentId"),
        effectiveTo: fieldText(formData, "effectiveTo") || null,
        reason: fieldText(formData, "reason") || null,
        clientCampusId: fieldText(formData, "campusId") || null,
      }),
  );
}

export async function assignSectionClassTeacherAction(formData: FormData): Promise<MappingActionResult> {
  return run(
    "Class teacher updated.",
    [
      ...SETUP_PATHS,
      "/academics/admin/mappings",
      "/academics/coordinator/mappings",
      "/academics/admin/scheduling",
      "/academics/coordinator/scheduling",
    ],
    () =>
      assignSectionClassTeacher({
        sectionId: fieldText(formData, "sectionId"),
        facultyUserId: fieldText(formData, "facultyUserId"),
        reason: fieldText(formData, "reason"),
        clientCampusId: fieldText(formData, "campusId") || null,
      }),
  );
}

export async function closeSectionClassTeacherAction(formData: FormData): Promise<MappingActionResult> {
  return run(
    "Class teacher assignment closed. Faculty profile remains active.",
    [
      ...SETUP_PATHS,
      "/academics/admin/faculty",
      "/academics/admin/mappings",
      "/academics/coordinator/mappings",
      "/academics/admin/scheduling",
      "/academics/coordinator/scheduling",
    ],
    () =>
      closeSectionClassTeacher({
        assignmentId: fieldText(formData, "assignmentId"),
        effectiveTo: fieldText(formData, "effectiveTo") || null,
        reason: fieldText(formData, "reason") || null,
        clientCampusId: fieldText(formData, "campusId") || null,
      }),
  );
}

export async function loadFacultyAssignmentsEditorAction(
  facultyProfileId: string,
): Promise<
  { ok: true; data: FacultyAssignmentsEditorContext } | { ok: false; message: string }
> {
  try {
    const data = await loadFacultyAssignmentsEditorContext(facultyProfileId);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Faculty assignments editor load failed");
    }
    return { ok: false, message: safe.message };
  }
}

export async function loadSectionClassTeacherAction(
  sectionId: string,
): Promise<{ ok: true; detail: SectionClassTeacherDetail } | { ok: false; message: string }> {
  try {
    const detail = await getSectionClassTeacherDetail(sectionId);
    return { ok: true, detail };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Class teacher detail failed");
    }
    return { ok: false, message: safe.message };
  }
}

/** On-demand faculty options for class-teacher assign (not loaded on sections table nav). */
export async function loadCampusAcademicsFacultyAction(): Promise<
  { ok: true; faculty: CampusFacultyOption[] } | { ok: false; message: string }
> {
  try {
    const faculty = await listCampusAcademicsFaculty();
    return { ok: true, faculty };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Campus academics faculty list failed");
    }
    return { ok: false, message: safe.message };
  }
}

export async function assignStudentAcademicHouseAction(
  formData: FormData,
): Promise<MappingActionResult> {
  return run("Student allocated to house.", [...SETUP_PATHS, "/academics/admin/students"], () =>
    assignStudentAcademicHouse({
      studentProfileId: fieldText(formData, "studentProfileId"),
      houseId: fieldText(formData, "houseId"),
      reason: fieldText(formData, "reason"),
      clientCampusId: fieldText(formData, "campusId") || null,
    }),
  );
}

export async function assignStudentsAcademicHouseAction(
  formData: FormData,
): Promise<MappingActionResult> {
  const raw = fieldText(formData, "studentProfileIds");
  const studentProfileIds = raw
    .split(/[\s,]+/)
    .map((id) => id.trim())
    .filter(Boolean);
  return run(
    studentProfileIds.length === 1
      ? "Student allocated to house."
      : `${studentProfileIds.length} students allocated to house.`,
    [...SETUP_PATHS, "/academics/admin/students"],
    () =>
      assignStudentsAcademicHouse({
        studentProfileIds,
        houseId: fieldText(formData, "houseId"),
        reason: fieldText(formData, "reason"),
        clientCampusId: fieldText(formData, "campusId") || null,
      }),
  );
}

export async function loadHouseStudentsAction(
  houseId: string,
): Promise<{ ok: true; students: AcademicHouseStudentRow[] } | { ok: false; message: string }> {
  try {
    const students = await listStudentsInAcademicHouse(houseId);
    return { ok: true, students };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function loadSectionStudentsAction(
  sectionId: string,
): Promise<{ ok: true; students: AcademicHouseStudentRow[] } | { ok: false; message: string }> {
  try {
    const students = await listStudentsInSection(sectionId);
    return { ok: true, students };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function loadHouseAssignableStudentsAction(
  search?: string,
): Promise<
  { ok: true; students: HouseAssignableStudentOption[] } | { ok: false; message: string }
> {
  try {
    const students = await listCampusStudentsForHouseAssign(search);
    return { ok: true, students };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function loadOwnClassTeacherRostersAction(): Promise<
  { ok: true; rows: FacultyClassTeacherSectionRoster[] } | { ok: false; message: string }
> {
  try {
    const rows = await listOwnClassTeacherRosters();
    return { ok: true, rows };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function loadOwnMenteeRostersAction(): Promise<
  { ok: true; rows: FacultyMenteeRoster[] } | { ok: false; message: string }
> {
  try {
    const rows = await listOwnMenteeRosters();
    return { ok: true, rows };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function loadSectionFacultyAllocationAction(input: {
  sectionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
}): Promise<
  | { ok: true; data: SectionFacultyAllocationContext }
  | { ok: false; message: string }
> {
  try {
    const data = await loadSectionFacultyAllocation(input);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Section faculty allocation load failed");
    }
    return { ok: false, message: safe.message };
  }
}

export async function upsertSectionSubjectFacultyAction(
  formData: FormData,
): Promise<MappingActionResult> {
  try {
    const result = await upsertSectionSubjectFaculty({
      sectionId: fieldText(formData, "sectionId"),
      programmeId: fieldText(formData, "programmeId"),
      batchId: fieldText(formData, "batchId"),
      semesterId: fieldText(formData, "semesterId"),
      subjectId: fieldText(formData, "subjectId"),
      facultyProfileId: fieldText(formData, "facultyProfileId"),
      changeReason: fieldText(formData, "changeReason") || null,
    });
    for (const path of [
      ...SETUP_PATHS,
      "/academics/admin/mappings",
      "/academics/coordinator/mappings",
      "/academics/admin/scheduling",
      "/academics/admin/students",
    ]) {
      revalidatePath(path);
    }
    return {
      ok: true,
      message: result.changed
        ? "Subject faculty assignment saved for this section."
        : "Subject faculty assignment unchanged.",
      assignmentId: result.assignmentId,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Section subject faculty upsert failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
