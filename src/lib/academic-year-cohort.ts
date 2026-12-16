/**
 * Pure helpers for programme ↔ academic year cohort (batch) linking.
 * Creation and repair share the same uniqueness rules.
 */

export type CohortCandidate = {
  id: string;
  status: "ACTIVE" | "ARCHIVED" | string;
  programmeId: string;
  academicYearId: string | null;
  campusId: string | null;
  name?: string | null;
};

export type SectionCohortRef = {
  id: string;
  name: string;
  batchId: string;
  batchProgrammeId: string | null;
  batchAcademicYearId: string | null;
  batchCampusId: string | null;
};

export type CohortLinkDecision =
  | { action: "reuse"; batchId: string; reason: "already_linked" }
  | { action: "reactivate"; batchId: string; reason: "archived_match" }
  | { action: "create"; reason: "missing" }
  | { action: "refuse"; reason: "ambiguous_active" | "ambiguous_archived"; count: number };

/**
 * Decide how to link programme + academic year + campus to exactly one cohort.
 * Never picks silently among multiple ACTIVE matches.
 */
export function decideProgrammeAcademicYearCohortLink(
  candidates: CohortCandidate[],
  input: { programmeId: string; academicYearId: string; campusId: string },
): CohortLinkDecision {
  const matches = candidates.filter(
    (row) =>
      row.programmeId === input.programmeId &&
      row.academicYearId === input.academicYearId &&
      row.campusId === input.campusId,
  );
  const active = matches.filter((row) => row.status === "ACTIVE");
  if (active.length === 1) {
    return { action: "reuse", batchId: active[0]!.id, reason: "already_linked" };
  }
  if (active.length > 1) {
    return { action: "refuse", reason: "ambiguous_active", count: active.length };
  }
  const archived = matches.filter((row) => row.status === "ARCHIVED");
  if (archived.length === 1) {
    return { action: "reactivate", batchId: archived[0]!.id, reason: "archived_match" };
  }
  if (archived.length > 1) {
    return { action: "refuse", reason: "ambiguous_archived", count: archived.length };
  }
  return { action: "create", reason: "missing" };
}

/**
 * Sections already tied to this academic year on the campus, but to a different programme.
 * Operators must not re-point those sections when repairing a missing TEST mapping.
 */
export function sectionsReferencingOtherProgrammeForYear(
  sections: SectionCohortRef[],
  input: { academicYearId: string; campusId: string; programmeId: string },
) {
  return sections.filter(
    (section) =>
      section.batchCampusId === input.campusId &&
      section.batchAcademicYearId === input.academicYearId &&
      section.batchProgrammeId != null &&
      section.batchProgrammeId !== input.programmeId,
  );
}

export function buildProgrammeYearCohortLabels(input: {
  campusCode: string;
  programmeCode: string;
  academicYearName: string;
  academicYearCode: string;
}) {
  const campusCode = input.campusCode || "CAMPUS";
  return {
    name: `${campusCode} ${input.programmeCode} ${input.academicYearName}`.slice(0, 120),
    code: `${campusCode}-${input.programmeCode}-${input.academicYearCode}`.slice(0, 32),
  };
}
