"use server";

import { revalidatePath } from "next/cache";
import {
  FACULTY_TEACHING_MATERIALS_PATH,
  STUDENT_TEACHING_MATERIALS_PATH,
} from "@/lib/academic/teaching-materials-ui";
import { parseTeachingMaterialCategory } from "@/lib/validation/academic-teaching-materials";
import { requireAcademicRole } from "@/server/authz/modules";
import { requireActiveUser } from "@/server/authz/require-user";
import { getAcademicTeachingMaterialsService } from "@/server/services/academic-teaching-materials/service";

const FACULTY_MATERIAL_MUTATION_ROLES = [
  "FACULTY",
  "MODULE_ADMIN",
  "SUPER_ADMIN",
  "GLOBAL_SUPER_ADMIN",
] as const;

function revalidateTeachingMaterials() {
  for (const path of [
    FACULTY_TEACHING_MATERIALS_PATH,
    STUDENT_TEACHING_MATERIALS_PATH,
    "/faculty/teaching-materials",
    "/student/teaching-materials",
  ]) {
    revalidatePath(path);
  }
}

export async function publishAcademicTeachingMaterialAction(materialId: string) {
  await requireAcademicRole([...FACULTY_MATERIAL_MUTATION_ROLES]);
  const service = getAcademicTeachingMaterialsService();
  const result = await service.publish(materialId);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateTeachingMaterials();
  return { ok: true as const };
}

export async function unpublishAcademicTeachingMaterialAction(materialId: string) {
  await requireAcademicRole([...FACULTY_MATERIAL_MUTATION_ROLES]);
  const service = getAcademicTeachingMaterialsService();
  const result = await service.unpublish(materialId);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateTeachingMaterials();
  return { ok: true as const };
}

export async function archiveAcademicTeachingMaterialAction(materialId: string) {
  await requireAcademicRole([...FACULTY_MATERIAL_MUTATION_ROLES]);
  const service = getAcademicTeachingMaterialsService();
  const result = await service.archive(materialId);
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateTeachingMaterials();
  return { ok: true as const };
}

export async function updateAcademicTeachingMaterialDraftAction(formData: FormData) {
  await requireAcademicRole([...FACULTY_MATERIAL_MUTATION_ROLES]);
  const materialId = String(formData.get("materialId") || "");
  const title = String(formData.get("title") || "");
  const description = String(formData.get("description") || "") || null;
  const categoryRaw = String(formData.get("category") || "");
  const category = parseTeachingMaterialCategory(categoryRaw);
  if (!category) {
    return { ok: false as const, message: "Material category is invalid." };
  }

  const assignmentRaw = formData.getAll("assignmentIds");
  const assignmentIds =
    assignmentRaw.length > 0
      ? assignmentRaw
          .flatMap((value) => String(value).split(","))
          .map((value) => value.trim())
          .filter(Boolean)
      : null;

  const service = getAcademicTeachingMaterialsService();
  const result = await service.updateDraft({
    materialId,
    title,
    description,
    category,
    assignmentIds,
  });
  if (!result.ok) return { ok: false as const, message: result.message };
  revalidateTeachingMaterials();
  return { ok: true as const, id: result.data.id };
}

export async function getAcademicTeachingMaterialDownloadUrlAction(materialId: string) {
  await requireActiveUser();
  const service = getAcademicTeachingMaterialsService();
  const result = await service.getDownloadUrl(materialId);
  if (!result.ok) return { ok: false as const, message: result.message };
  return {
    ok: true as const,
    url: result.data.url,
    expiresInSeconds: result.data.expiresInSeconds,
  };
}
