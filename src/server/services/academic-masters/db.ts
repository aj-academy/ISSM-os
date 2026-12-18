import { AppError } from "@/lib/errors/app-error";

export function mapMasterWriteError(error: { code?: string; message?: string }) {
  if (error.code === "23505") {
    throw new AppError("CONFLICT", "A record with this code or name already exists.");
  }
  if (error.code === "23503") {
    throw new AppError(
      "CONFLICT",
      "This record is referenced by other academic records and cannot be modified.",
    );
  }
  if (error.code === "23514") {
    throw new AppError("VALIDATION_ERROR", "The submitted values do not satisfy academic rules.");
  }
  if (error.code === "42501") {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage this record. It may belong to another campus or outside your Academics Admin scope.",
    );
  }
  if (error.code === "PGRST116") {
    throw new AppError(
      "NOT_FOUND",
      "This record belongs to another campus or could not be found in your current campus scope.",
    );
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
