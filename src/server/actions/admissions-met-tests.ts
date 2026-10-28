"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  activateMetTest,
  archiveMetTest,
  createMetTest,
  deactivateMetTest,
  deleteMetTestDraft,
  duplicateMetTest,
  getMetTestDetail,
  listMetTests,
  publishMetTest,
  saveMetQuestions,
  updateMetTestDraft,
  type AdmissionMetQuestion,
} from "@/server/services/admissions/met-tests";

export type AdmissionsMetTestActionResult =
  | { ok: true; message: string; id?: string; code?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const MET_PATH = "/admissions/applications/met-tests";

function revalidateMet(testId?: string) {
  revalidatePath(MET_PATH);
  revalidatePath("/admissions/applications");
  revalidatePath("/admissions/assessments");
  if (testId) revalidatePath(`${MET_PATH}/${testId}`);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
): Promise<AdmissionsMetTestActionResult> {
  try {
    const result = await work();
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    const code =
      result && typeof result === "object" && "code" in result && typeof result.code === "string"
        ? result.code
        : undefined;
    revalidateMet(id);
    return { ok: true, message: label, id, code };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions MET test action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function listMetTestsAction() {
  try {
    const tests = await listMetTests();
    return { ok: true as const, message: "MET tests loaded.", tests };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function getMetTestDetailAction(testId: string) {
  try {
    const detail = await getMetTestDetail(testId);
    return { ok: true as const, message: "MET test loaded.", detail };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createMetTestAction(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  return run("MET test created.", () =>
    createMetTest(
      {
        title: String(payload.title ?? ""),
        description: String(payload.description ?? "") || null,
        durationMinutes: payload.durationMinutes
          ? Number(payload.durationMinutes)
          : undefined,
        passMark: payload.passMark ? Number(payload.passMark) : undefined,
        attemptsAllowed: payload.attemptsAllowed ? Number(payload.attemptsAllowed) : undefined,
        deliveryMode: payload.deliveryMode === "HTML" ? "HTML" : "NATIVE",
      },
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

export async function updateMetTestDraftAction(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  const id = String(formData.get("id") ?? payload.id ?? "");
  return run("MET test updated.", () =>
    updateMetTestDraft(
      {
        id,
        title: payload.title !== undefined ? String(payload.title) : undefined,
        description:
          payload.description !== undefined ? String(payload.description) || null : undefined,
        durationMinutes:
          payload.durationMinutes !== undefined ? Number(payload.durationMinutes) : undefined,
        passMark: payload.passMark !== undefined ? Number(payload.passMark) : undefined,
        attemptsAllowed:
          payload.attemptsAllowed !== undefined ? Number(payload.attemptsAllowed) : undefined,
        autoSubmitOnTimeout:
          payload.autoSubmitOnTimeout !== undefined
            ? String(payload.autoSubmitOnTimeout) === "true"
            : undefined,
        randomizeQuestions:
          payload.randomizeQuestions !== undefined
            ? String(payload.randomizeQuestions) === "true"
            : undefined,
        instructions: payload.instructions !== undefined ? String(payload.instructions) : undefined,
        htmlSource: payload.htmlSource !== undefined ? String(payload.htmlSource) : undefined,
        cameraRequired:
          payload.cameraRequired !== undefined ? String(payload.cameraRequired) === "true" : undefined,
        snapshotIntervalMinutes:
          payload.snapshotIntervalMinutes !== undefined
            ? ([1, 2, 3, 5].includes(Number(payload.snapshotIntervalMinutes))
                ? (Number(payload.snapshotIntervalMinutes) as 1 | 2 | 3 | 5)
                : 3)
            : undefined,
        monitorTabSwitch:
          payload.monitorTabSwitch !== undefined ? String(payload.monitorTabSwitch) === "true" : undefined,
        monitorFullscreen:
          payload.monitorFullscreen !== undefined ? String(payload.monitorFullscreen) === "true" : undefined,
      },
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

export async function saveMetQuestionsAction(formData: FormData) {
  const testId = String(formData.get("testId") ?? formData.get("id") ?? "");
  const questionsJson = String(formData.get("questionsJson") ?? "[]");
  let questions: AdmissionMetQuestion[] = [];
  try {
    questions = JSON.parse(questionsJson) as AdmissionMetQuestion[];
  } catch {
    return { ok: false, message: "Invalid questions payload." };
  }
  return run("MET questions saved.", async () => {
    await saveMetQuestions(testId, questions, String(formData.get("institutionId") ?? ""));
    return { id: testId };
  });
}

export async function publishMetTestAction(formData: FormData) {
  const testId = String(formData.get("testId") ?? formData.get("id") ?? "");
  return run("MET test published.", () =>
    publishMetTest(testId, String(formData.get("institutionId") ?? "")),
  );
}

export async function archiveMetTestAction(formData: FormData) {
  const testId = String(formData.get("testId") ?? formData.get("id") ?? "");
  return run("Assessment archived.", () =>
    archiveMetTest(testId, String(formData.get("institutionId") ?? "")),
  );
}

export async function deactivateMetTestAction(formData: FormData) {
  const testId = String(formData.get("testId") ?? formData.get("id") ?? "");
  return run("Assessment deactivated. Existing attempts are unchanged.", () =>
    deactivateMetTest(testId, String(formData.get("institutionId") ?? "")),
  );
}

export async function activateMetTestAction(formData: FormData) {
  const testId = String(formData.get("testId") ?? formData.get("id") ?? "");
  return run("Assessment activated.", () =>
    activateMetTest(testId, String(formData.get("institutionId") ?? "")),
  );
}

export async function deleteMetTestDraftAction(formData: FormData) {
  const testId = String(formData.get("testId") ?? formData.get("id") ?? "");
  return run("Unused draft deleted.", () =>
    deleteMetTestDraft(testId, String(formData.get("institutionId") ?? "")),
  );
}

export async function duplicateMetTestAction(formData: FormData) {
  const testId = String(formData.get("testId") ?? formData.get("id") ?? "");
  const payload = admissionsFormPayload(formData);
  return run("Assessment duplicated as a new draft.", () =>
    duplicateMetTest(
      testId,
      { title: String(payload.title ?? "") || undefined },
      String(formData.get("institutionId") ?? ""),
    ),
  );
}
