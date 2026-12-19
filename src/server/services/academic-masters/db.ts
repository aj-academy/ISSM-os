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
  const message = error.message ?? "";
  if (message.includes("SETUP_DELETE_INSTITUTION_SCOPE_FORBIDDEN")) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage this institution-wide Academic Setup record.",
    );
  }
  if (message.includes("SETUP_DELETE_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have permission to manage this record.");
  }
  if (message.includes("SETUP_DELETE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "That Academic Setup record was not found.");
  }
  if (message.includes("SETUP_DELETE_CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "This record belongs to another campus.");
  }
  if (message.includes("SETUP_DELETE_CAMPUS_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Select a campus before deleting this Academic Setup record.");
  }
  if (message.includes("SETUP_RESTORE_INSTITUTION_SCOPE_FORBIDDEN")) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to restore this institution-wide Academic Setup record.",
    );
  }
  if (message.includes("SETUP_RESTORE_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have permission to restore this record.");
  }
  if (message.includes("SETUP_RESTORE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "That deleted Academic Setup record was not found.");
  }
  if (message.includes("SETUP_RESTORE_CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "This record belongs to another campus.");
  }
  if (message.includes("SETUP_RESTORE_CAMPUS_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Select a campus before restoring this Academic Setup record.");
  }
  if (message.includes("SETUP_RESTORE_CONFLICT")) {
    throw new AppError(
      "CONFLICT",
      "Cannot restore because an active record with the same code or name already exists.",
    );
  }
  if (
    message.includes("SETUP_RESTORE_PARENT_MISSING") ||
    message.includes("SETUP_RESTORE_PARENT_DELETED")
  ) {
    throw new AppError(
      "CONFLICT",
      "Cannot restore because a required parent Academic Setup record is missing or still deleted.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_ENROLMENTS") || message.includes("SETUP_DELETE_HAS_STUDENTS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because active students or enrolments are assigned.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_ASSIGNMENTS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because active faculty assignments still reference this record. End them first.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_CLASS_TEACHER")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because an active class teacher is assigned. Reassign or close that assignment first.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_MENTORS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because an active mentor is assigned to this house. Close that assignment first.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_TIMETABLE")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because timetable entries still reference this record. Archive those entries first.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_ATTENDANCE")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because attendance records still reference this record.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_ASSESSMENTS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because assessments still reference this record.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_MATERIALS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because teaching materials still reference this record.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_ADMISSIONS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because Admissions records still reference this academic configuration.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_CHILDREN") || message.includes("SETUP_DELETE_ENTITY_INVALID")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because dependent Academic Setup records still exist.",
    );
  }
  if (message.includes("HOUSE_DELETE_FORBIDDEN")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete this house while protected house rules still apply.",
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
