import { AppError } from "@/lib/errors/app-error";

export function mapMasterWriteError(error: { code?: string; message?: string }) {
  if (error.code === "23505") {
    throw new AppError("CONFLICT", "A record with this code or name already exists.");
  }
  if (error.message?.includes("SECTION_HIERARCHY_MISMATCH")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Batch and semester must belong to the same programme.",
    );
  }
  if (error.message?.includes("SUBJECT_SEMESTER_MISMATCH")) {
    throw new AppError("VALIDATION_ERROR", "Semester must belong to the selected programme.");
  }
  if (error.message?.includes("INSTITUTION_MISMATCH")) {
    throw new AppError("VALIDATION_ERROR", "Related records must belong to the same institution.");
  }
  throw new AppError("INTERNAL_ERROR");
}
