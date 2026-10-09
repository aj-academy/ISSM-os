"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  getSubjectSyllabus,
  upsertSubjectSyllabus,
  type SubjectSyllabusDto,
} from "@/server/services/academic-masters/syllabus";

export type SyllabusActionResult =
  | { ok: true; message: string; data?: SubjectSyllabusDto }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export async function loadSubjectSyllabusAction(subjectId: string): Promise<SyllabusActionResult> {
  try {
    const data = await getSubjectSyllabus(subjectId);
    return {
      ok: true,
      message: data ? "Syllabus loaded." : "No syllabus yet.",
      data: data ?? undefined,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error("Load syllabus failed");
    return { ok: false, message: safe.message };
  }
}

export async function saveSubjectSyllabusAction(formData: FormData): Promise<SyllabusActionResult> {
  try {
    const unitsRaw = String(formData.get("unitsJson") ?? "[]");
    let units: unknown[] = [];
    try {
      units = JSON.parse(unitsRaw) as unknown[];
    } catch {
      return { ok: false, message: "Syllabus units could not be read." };
    }
    const subjectId = String(formData.get("subjectId") ?? "");
    const before = await getSubjectSyllabus(subjectId);
    const data = await upsertSubjectSyllabus({
      subjectId,
      overview: String(formData.get("overview") ?? ""),
      units,
    });
    revalidatePath("/academics/admin/academic");
    return {
      ok: true,
      message: before
        ? "Syllabus updated successfully."
        : "Syllabus saved successfully.",
      data,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error("Save syllabus failed");
    return {
      ok: false,
      message: "Unable to save syllabus. Please try again.",
      fieldErrors: safe.fieldErrors,
    };
  }
}
