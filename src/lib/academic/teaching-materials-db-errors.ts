export type TeachingMaterialsMutationFailure = {
  ok: false;
  code: string;
  message: string;
};

export const TEACHING_MATERIALS_SCHEMA_UNAVAILABLE_MESSAGE =
  "Teaching Materials is not available on this environment yet. Database migration 20261215210000 must be applied before faculty can upload or students can view materials.";

export function isTeachingMaterialsSchemaMissing(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): boolean {
  if (!error) return false;
  const raw = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`.toLowerCase();
  const code = String(error.code ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "PGRST202" ||
    (raw.includes("academic_teaching_materials") &&
      (raw.includes("does not exist") ||
        raw.includes("could not find") ||
        raw.includes("schema cache")))
  );
}

export function mapTeachingMaterialsDbError(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
} | null): TeachingMaterialsMutationFailure {
  const raw = `${error?.message ?? ""} ${error?.details ?? ""} ${error?.hint ?? ""}`.toUpperCase();
  const pgCode = error?.code ?? "";

  if (isTeachingMaterialsSchemaMissing(error)) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_SCHEMA_UNAVAILABLE",
      message: TEACHING_MATERIALS_SCHEMA_UNAVAILABLE_MESSAGE,
    };
  }

  if (
    raw.includes("TEACHING_MATERIAL_FORBIDDEN") ||
    raw.includes("TEACHING_MATERIAL_ASSIGNMENT_FORBIDDEN") ||
    raw.includes("TEACHING_MATERIAL_FACULTY_REQUIRED") ||
    raw.includes("PERMISSION DENIED") ||
    pgCode === "42501"
  ) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_FORBIDDEN",
      message: "You do not have permission to perform this teaching materials action.",
    };
  }
  if (raw.includes("TEACHING_MATERIAL_NOT_FOUND") || pgCode === "PGRST116") {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_NOT_FOUND",
      message: "This teaching material could not be found.",
    };
  }
  if (raw.includes("TEACHING_MATERIAL_TARGETS_REQUIRED")) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_TARGETS_REQUIRED",
      message: "Select at least one class section before publishing.",
    };
  }
  if (raw.includes("TEACHING_MATERIAL_NOT_EDITABLE")) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_NOT_EDITABLE",
      message: "Only draft or unpublished materials can be edited.",
    };
  }
  if (raw.includes("TEACHING_MATERIAL_NOT_PUBLISHABLE")) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_NOT_PUBLISHABLE",
      message: "This material cannot be published in its current status.",
    };
  }
  if (raw.includes("TEACHING_MATERIAL_NOT_PUBLISHED")) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_NOT_PUBLISHED",
      message: "Only published materials can be unpublished.",
    };
  }
  if (raw.includes("TEACHING_MATERIAL_STORAGE_PATH_INVALID")) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_STORAGE_PATH_INVALID",
      message: "Uploaded file path is invalid for teaching materials.",
    };
  }
  if (
    raw.includes("TEACHING_MATERIAL") ||
    raw.includes("CHECK CONSTRAINT") ||
    raw.includes("VALIDATION")
  ) {
    return {
      ok: false,
      code: "TEACHING_MATERIAL_VALIDATION",
      message: "Teaching material details are invalid. Check the file and form fields.",
    };
  }
  return {
    ok: false,
    code: "TEACHING_MATERIAL_UNAVAILABLE",
    message: "Teaching materials could not be updated. Try again.",
  };
}
