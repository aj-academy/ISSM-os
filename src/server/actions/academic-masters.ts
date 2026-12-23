"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createAcademicYear,
  createBatch,
  createProgramme,
  createSection,
  createSemester,
  createSpecialization,
  createSubject,
  deleteAcademicSetupMaster,
  linkProgrammeToAcademicYear,
  previewAcademicSetupDeleteImpact,
  restoreAcademicSetupMaster,
  setAcademicYearStatus,
  setBatchStatus,
  setProgrammeStatus,
  setSectionStatus,
  setSemesterStatus,
  setSpecializationStatus,
  setSubjectStatus,
  updateAcademicYear,
  updateBatch,
  updateProgramme,
  updateSection,
  updateSemester,
  updateSpecialization,
  updateSubject,
  type AcademicSetupDeleteImpact,
  type DeletableAcademicTab,
} from "@/server/services/academic-masters/write";
import { archiveProvenDummyProgrammes } from "@/server/services/academic-masters/client-programme-cleanup";

export type MasterActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

async function run(label: string, work: () => Promise<unknown>): Promise<MasterActionResult> {
  try {
    const result = await work();
    revalidatePath("/academics/admin/academic");
    const id =
      result && typeof result === "object" && "id" in result && typeof (result as { id: unknown }).id === "string"
        ? (result as { id: string }).id
        : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academic master action failed", { label });
    }
    return {
      ok: false,
      message: safe.message,
      fieldErrors: safe.fieldErrors,
    };
  }
}

export async function createProgrammeAction(formData: FormData) {
  return run("Programme created.", () =>
    createProgramme(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateProgrammeAction(formData: FormData) {
  return run("Programme updated.", () =>
    updateProgramme(String(formData.get("id")), formObject(formData)),
  );
}

export async function setProgrammeStatusAction(formData: FormData) {
  return run("Programme status updated.", () => setProgrammeStatus(formObject(formData)));
}

export async function createAcademicYearAction(formData: FormData) {
  return run("Academic year created.", () =>
    createAcademicYear(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateAcademicYearAction(formData: FormData) {
  return run("Academic year updated.", () =>
    updateAcademicYear(String(formData.get("id")), formObject(formData)),
  );
}

export async function setAcademicYearStatusAction(formData: FormData) {
  return run("Academic year status updated.", () => setAcademicYearStatus(formObject(formData)));
}

export async function linkProgrammeAcademicYearAction(formData: FormData) {
  return run("Programme linked to academic year cohort.", () =>
    linkProgrammeToAcademicYear(formObject(formData)),
  );
}

export async function createBatchAction(formData: FormData) {
  return run("Batch created.", () =>
    createBatch(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateBatchAction(formData: FormData) {
  return run("Batch updated.", () => updateBatch(String(formData.get("id")), formObject(formData)));
}

export async function setBatchStatusAction(formData: FormData) {
  return run("Batch status updated.", () => setBatchStatus(formObject(formData)));
}

export async function createSemesterAction(formData: FormData) {
  return run("Semester created.", () =>
    createSemester(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateSemesterAction(formData: FormData) {
  return run("Semester updated.", () =>
    updateSemester(String(formData.get("id")), formObject(formData)),
  );
}

export async function setSemesterStatusAction(formData: FormData) {
  return run("Semester status updated.", () => setSemesterStatus(formObject(formData)));
}

export async function createSectionAction(formData: FormData) {
  return run("Section created.", () =>
    createSection(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateSectionAction(formData: FormData) {
  return run("Section updated.", () =>
    updateSection(String(formData.get("id")), formObject(formData)),
  );
}

export async function setSectionStatusAction(formData: FormData) {
  return run("Section status updated.", () => setSectionStatus(formObject(formData)));
}

export async function createSubjectAction(formData: FormData) {
  return run("Subject created.", () =>
    createSubject(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateSubjectAction(formData: FormData) {
  return run("Subject updated.", () =>
    updateSubject(String(formData.get("id")), formObject(formData)),
  );
}

export async function setSubjectStatusAction(formData: FormData) {
  return run("Subject status updated.", () => setSubjectStatus(formObject(formData)));
}

export async function createSpecializationAction(formData: FormData) {
  return run("Specialization created.", () =>
    createSpecialization(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateSpecializationAction(formData: FormData) {
  return run("Specialization updated.", () =>
    updateSpecialization(String(formData.get("id")), formObject(formData)),
  );
}

export async function setSpecializationStatusAction(formData: FormData) {
  return run("Specialization status updated.", () =>
    setSpecializationStatus(formObject(formData)),
  );
}

export type DeleteImpactActionResult =
  | { ok: true; impact: AcademicSetupDeleteImpact }
  | { ok: false; message: string };

export async function previewAcademicSetupDeleteImpactAction(
  formData: FormData,
): Promise<DeleteImpactActionResult> {
  const tab = String(formData.get("tab") ?? "") as DeletableAcademicTab | "houses";
  const allowed: Array<DeletableAcademicTab | "houses"> = [
    "programmes",
    "academic-years",
    "batches",
    "semesters",
    "sections",
    "subjects",
    "specializations",
    "houses",
  ];
  if (!allowed.includes(tab)) {
    return { ok: false, message: "Unsupported Academic Setup delete target." };
  }
  try {
    const impact = await previewAcademicSetupDeleteImpact(tab, formObject(formData));
    return { ok: true, impact };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academic setup delete impact preview failed", { tab });
    }
    return { ok: false, message: safe.message };
  }
}

export async function deleteAcademicSetupMasterAction(formData: FormData) {
  const tab = String(formData.get("tab") ?? "") as DeletableAcademicTab;
  const allowed: DeletableAcademicTab[] = [
    "programmes",
    "academic-years",
    "batches",
    "semesters",
    "sections",
    "subjects",
    "specializations",
  ];
  if (!allowed.includes(tab)) {
    return { ok: false as const, message: "Unsupported Academic Setup delete target." };
  }
  return run("Record deleted successfully.", () =>
    deleteAcademicSetupMaster(tab, formObject(formData)),
  );
}

export async function restoreAcademicSetupMasterAction(formData: FormData) {
  const tab = String(formData.get("tab") ?? "") as DeletableAcademicTab;
  const allowed: DeletableAcademicTab[] = [
    "programmes",
    "academic-years",
    "batches",
    "semesters",
    "sections",
    "subjects",
    "specializations",
  ];
  if (!allowed.includes(tab)) {
    return { ok: false as const, message: "Unsupported Academic Setup restore target." };
  }
  return run("Record restored successfully.", () =>
    restoreAcademicSetupMaster(tab, formObject(formData)),
  );
}

export async function archiveProvenDummyProgrammesAction() {
  try {
    const result = await archiveProvenDummyProgrammes();
    revalidatePath("/academics/admin/academic");
    const message =
      result.archived.length > 0
        ? `Archived ${result.archived.length} development programme${result.archived.length === 1 ? "" : "s"}.`
        : result.blocked.length > 0
          ? "No programmes archived. Archive dependent batches/semesters/subjects first."
          : "No proven development programmes needed archiving.";
    return { ok: true as const, message, result };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}
