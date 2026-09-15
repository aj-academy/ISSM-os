import type { AcademicDimensions, CoordinatorScope } from "@/types/academic-mapping";

export function scopeMatches(
  scope: CoordinatorScope,
  target: Pick<AcademicDimensions, "programmeId" | "batchId" | "semesterId" | "sectionId">,
) {
  if (!scope.programmeId || scope.programmeId !== target.programmeId) {
    return false;
  }
  if (scope.batchId && scope.batchId !== target.batchId) {
    return false;
  }
  if (scope.semesterId && scope.semesterId !== target.semesterId) {
    return false;
  }
  if (scope.sectionId && scope.sectionId !== target.sectionId) {
    return false;
  }
  return true;
}

export function anyScopeMatches(
  scopes: CoordinatorScope[],
  target: Pick<AcademicDimensions, "programmeId" | "batchId" | "semesterId" | "sectionId">,
) {
  return scopes.some((scope) => scopeMatches(scope, target));
}

export function sameAcademicPlacement(
  current: AcademicDimensions,
  next: AcademicDimensions,
) {
  return (
    current.programmeId === next.programmeId &&
    current.batchId === next.batchId &&
    current.semesterId === next.semesterId &&
    current.sectionId === next.sectionId &&
    (current.specializationId ?? null) === (next.specializationId ?? null)
  );
}
