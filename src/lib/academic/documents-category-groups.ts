import {
  ACADEMIC_DOCUMENT_CATEGORIES,
  type AcademicDocumentCategory,
} from "@/types/academic-documents";

/** Owner-facing library groups mapped only onto existing AcademicDocumentCategory values. */
export const DOCUMENT_LIBRARY_GROUPS = [
  "ALL",
  "TEACHING_MATERIALS",
  "DEPARTMENT_DOCUMENTS",
  "STUDENT_DOCUMENTS",
] as const;

export type DocumentLibraryGroup = (typeof DOCUMENT_LIBRARY_GROUPS)[number];

export const DOCUMENT_LIBRARY_GROUP_LABELS: Record<DocumentLibraryGroup, string> = {
  ALL: "All",
  TEACHING_MATERIALS: "Teaching Materials",
  DEPARTMENT_DOCUMENTS: "Department Documents",
  STUDENT_DOCUMENTS: "Student Documents",
};

const TEACHING_MATERIALS: readonly AcademicDocumentCategory[] = [
  "FACULTY_TRAINING_MATERIAL",
];

const DEPARTMENT_DOCUMENTS: readonly AcademicDocumentCategory[] = [
  "FACULTY_ACADEMIC_RECORD",
  "FACULTY_SUPPORTING_FILE",
  "STUDENT_INSTITUTIONAL",
];

const STUDENT_DOCUMENTS: readonly AcademicDocumentCategory[] = [
  "STUDENT_CERTIFICATE",
  "STUDENT_ACADEMIC_RECORD",
  "STUDENT_SUPPORTING_FILE",
];

const GROUP_CATEGORIES: Record<
  Exclude<DocumentLibraryGroup, "ALL">,
  readonly AcademicDocumentCategory[]
> = {
  TEACHING_MATERIALS,
  DEPARTMENT_DOCUMENTS,
  STUDENT_DOCUMENTS,
};

export function categoriesForDocumentLibraryGroup(
  group: DocumentLibraryGroup,
): readonly AcademicDocumentCategory[] {
  if (group === "ALL") return ACADEMIC_DOCUMENT_CATEGORIES;
  return GROUP_CATEGORIES[group];
}

export function documentLibraryGroupForCategory(
  category: AcademicDocumentCategory,
): Exclude<DocumentLibraryGroup, "ALL"> {
  if ((TEACHING_MATERIALS as readonly string[]).includes(category)) {
    return "TEACHING_MATERIALS";
  }
  if ((DEPARTMENT_DOCUMENTS as readonly string[]).includes(category)) {
    return "DEPARTMENT_DOCUMENTS";
  }
  return "STUDENT_DOCUMENTS";
}

export function parseDocumentLibraryGroup(raw: unknown): DocumentLibraryGroup {
  const value = String(Array.isArray(raw) ? raw[0] : raw ?? "ALL").trim().toUpperCase();
  return (DOCUMENT_LIBRARY_GROUPS as readonly string[]).includes(value)
    ? (value as DocumentLibraryGroup)
    : "ALL";
}

export function documentMatchesLibraryGroup(
  category: AcademicDocumentCategory,
  group: DocumentLibraryGroup,
): boolean {
  if (group === "ALL") return true;
  return categoriesForDocumentLibraryGroup(group).includes(category);
}

/** Every existing category must map into exactly one non-ALL library group. */
export function assertDocumentCategoryGroupCoverage() {
  const mapped = new Set<AcademicDocumentCategory>();
  for (const group of ["TEACHING_MATERIALS", "DEPARTMENT_DOCUMENTS", "STUDENT_DOCUMENTS"] as const) {
    for (const category of GROUP_CATEGORIES[group]) {
      mapped.add(category);
    }
  }
  const missing = ACADEMIC_DOCUMENT_CATEGORIES.filter((c) => !mapped.has(c));
  const extras = [...mapped].filter(
    (c) => !(ACADEMIC_DOCUMENT_CATEGORIES as readonly string[]).includes(c),
  );
  return { missing, extras, complete: missing.length === 0 && extras.length === 0 };
}
