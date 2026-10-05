import { AppError } from "@/lib/errors/app-error";
import {
  assertActiveForNewUse,
  assertSameInstitution,
} from "@/server/services/academic-masters/hierarchy";

export type PlacementRefs = {
  programme: { id: string; institution_id: string; status: string } | null;
  batch: { id: string; institution_id: string; programme_id: string; status: string } | null;
  semester: {
    id: string;
    institution_id: string;
    programme_id: string;
    status: string;
    sequence_no?: number;
  } | null;
  section: {
    id: string;
    institution_id: string;
    batch_id: string;
    semester_id: string;
    status: string;
  } | null;
  specialization?: { id: string; institution_id: string; programme_id: string; status: string } | null;
  subject?: {
    id: string;
    institution_id: string;
    programme_id: string;
    semester_id: string | null;
    status: string;
  } | null;
};

export function assertEnrolmentHierarchy(institutionId: string, refs: PlacementRefs) {
  assertSameInstitution(institutionId, refs.programme, "Programme");
  assertActiveForNewUse(refs.programme, "Programme");
  assertSameInstitution(institutionId, refs.batch, "Batch");
  assertActiveForNewUse(refs.batch, "Batch");
  assertSameInstitution(institutionId, refs.semester, "Semester");
  assertActiveForNewUse(refs.semester, "Semester");
  assertSameInstitution(institutionId, refs.section, "Section");
  assertActiveForNewUse(refs.section, "Section");

  if (!refs.programme || !refs.batch || !refs.semester || !refs.section) {
    throw new AppError("VALIDATION_ERROR", "Academic placement is incomplete.");
  }
  if (refs.batch.programme_id !== refs.programme.id) {
    throw new AppError("VALIDATION_ERROR", "Batch does not belong to the selected programme.");
  }
  if (refs.semester.programme_id !== refs.programme.id) {
    throw new AppError("VALIDATION_ERROR", "Semester does not belong to the selected programme.");
  }
  if (refs.section.batch_id !== refs.batch.id || refs.section.semester_id !== refs.semester.id) {
    throw new AppError("VALIDATION_ERROR", "Section is not compatible with the selected batch and semester.");
  }
  if (refs.specialization) {
    assertSameInstitution(institutionId, refs.specialization, "Specialization");
    assertActiveForNewUse(refs.specialization, "Specialization");
    if (refs.specialization.programme_id !== refs.programme.id) {
      throw new AppError("VALIDATION_ERROR", "Specialization does not belong to the selected programme.");
    }
  }
}

export function assertAssignmentHierarchy(institutionId: string, refs: PlacementRefs) {
  assertEnrolmentHierarchy(institutionId, refs);
  if (!refs.subject || !refs.programme || !refs.semester) {
    throw new AppError("VALIDATION_ERROR", "Subject is required.");
  }
  assertSameInstitution(institutionId, refs.subject, "Subject");
  assertActiveForNewUse(refs.subject, "Subject");
  if (refs.subject.programme_id !== refs.programme.id) {
    throw new AppError("VALIDATION_ERROR", "Subject does not belong to the selected programme.");
  }
  if (refs.subject.semester_id && refs.subject.semester_id !== refs.semester.id) {
    throw new AppError("VALIDATION_ERROR", "Subject is not valid for the selected semester.");
  }
}

export function assertScopeHierarchy(
  institutionId: string,
  refs: Pick<PlacementRefs, "programme" | "batch" | "semester" | "section">,
) {
  if (!refs.programme) {
    throw new AppError("VALIDATION_ERROR", "Programme is required for coordinator scope.");
  }
  assertSameInstitution(institutionId, refs.programme, "Programme");
  if (refs.batch) {
    assertSameInstitution(institutionId, refs.batch, "Batch");
    if (refs.batch.programme_id !== refs.programme.id) {
      throw new AppError("VALIDATION_ERROR", "Batch does not belong to the selected programme.");
    }
  }
  if (refs.semester) {
    assertSameInstitution(institutionId, refs.semester, "Semester");
    if (refs.semester.programme_id !== refs.programme.id) {
      throw new AppError("VALIDATION_ERROR", "Semester does not belong to the selected programme.");
    }
  }
  if (refs.section) {
    if (!refs.batch || !refs.semester) {
      throw new AppError("VALIDATION_ERROR", "Section scope requires a batch and semester.");
    }
    assertSameInstitution(institutionId, refs.section, "Section");
    if (refs.section.batch_id !== refs.batch.id || refs.section.semester_id !== refs.semester.id) {
      throw new AppError("VALIDATION_ERROR", "Section does not belong to the selected batch and semester.");
    }
  }
}
