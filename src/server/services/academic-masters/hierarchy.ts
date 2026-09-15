import { AppError } from "@/lib/errors/app-error";

export type ProgrammeRef = {
  id: string;
  institution_id: string;
  status: string;
};

export type AcademicYearRef = {
  id: string;
  institution_id: string;
  status: string;
};

export type BatchRef = {
  id: string;
  institution_id: string;
  programme_id: string;
  status: string;
};

export type SemesterRef = {
  id: string;
  institution_id: string;
  programme_id: string;
  status: string;
};

export function assertSameInstitution(
  institutionId: string,
  record: { institution_id: string } | null,
  label: string,
) {
  if (!record) {
    throw new AppError("NOT_FOUND", `${label} was not found.`);
  }
  if (record.institution_id !== institutionId) {
    throw new AppError("VALIDATION_ERROR", `${label} does not belong to this institution.`);
  }
}

export function assertActiveForNewUse(record: { status: string } | null, label: string) {
  if (!record) {
    throw new AppError("NOT_FOUND", `${label} was not found.`);
  }
  if (record.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", `${label} is archived and cannot be used for new records.`);
  }
}

export function assertBatchAcademicYear(
  institutionId: string,
  programme: ProgrammeRef | null,
  academicYear: AcademicYearRef | null,
) {
  assertSameInstitution(institutionId, programme, "Programme");
  assertActiveForNewUse(programme, "Programme");
  if (academicYear) {
    assertSameInstitution(institutionId, academicYear, "Academic year");
    assertActiveForNewUse(academicYear, "Academic year");
  }
}

export function assertSectionCompatibility(
  institutionId: string,
  batch: BatchRef | null,
  semester: SemesterRef | null,
) {
  assertSameInstitution(institutionId, batch, "Batch");
  assertSameInstitution(institutionId, semester, "Semester");
  assertActiveForNewUse(batch, "Batch");
  assertActiveForNewUse(semester, "Semester");

  if (!batch || !semester) {
    throw new AppError("VALIDATION_ERROR", "Batch and semester are required.");
  }

  if (batch.programme_id !== semester.programme_id) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Batch and semester must belong to the same programme.",
    );
  }
}

export function assertSubjectSemester(
  institutionId: string,
  programme: ProgrammeRef | null,
  semester: SemesterRef | null,
) {
  assertSameInstitution(institutionId, programme, "Programme");
  assertActiveForNewUse(programme, "Programme");
  if (!semester) {
    return;
  }
  assertSameInstitution(institutionId, semester, "Semester");
  assertActiveForNewUse(semester, "Semester");
  if (programme && semester.programme_id !== programme.id) {
    throw new AppError("VALIDATION_ERROR", "Semester must belong to the selected programme.");
  }
}

export function resolveInstitutionId(sessionInstitutionId: string, requestedInstitutionId?: string | null) {
  if (requestedInstitutionId && requestedInstitutionId !== sessionInstitutionId) {
    throw new AppError("FORBIDDEN", "You cannot act on another institution.");
  }
  return sessionInstitutionId;
}
