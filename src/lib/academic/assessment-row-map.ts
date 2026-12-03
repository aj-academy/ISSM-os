import {
  isAcademicAssessmentStatus,
  isAcademicAssessmentType,
} from "@/lib/academic/assessment-lifecycle";
import type { StudentAssessmentRecord } from "@/lib/academic/assessment-student";
import type { AssessmentDetail, AssessmentListItem } from "@/lib/academic/assessment-ui";
import type { AcademicAssessment } from "@/types/academic-assessments";

type Embedded = { name?: string | null; code?: string | null } | null;

export type AcademicAssessmentDbRow = {
  id: string;
  institution_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  subject_id: string;
  title: string;
  assessment_type: string;
  status: string;
  starts_at: string;
  ends_at: string | null;
  maximum_marks: number | string;
  instructions: string | null;
  cancellation_reason: string | null;
  student_visible_at: string | null;
  marks_status?: string | null;
  results_published_at?: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  programmes?: Embedded | Embedded[];
  batches?: Embedded | Embedded[];
  semesters?: Embedded | Embedded[];
  sections?: Embedded | Embedded[];
  subjects?: Embedded | Embedded[];
};

export const ACADEMIC_ASSESSMENT_SELECT = `
  id,
  institution_id,
  programme_id,
  batch_id,
  semester_id,
  section_id,
  subject_id,
  title,
  assessment_type,
  status,
  starts_at,
  ends_at,
  maximum_marks,
  instructions,
  cancellation_reason,
  student_visible_at,
  marks_status,
  results_published_at,
  created_by,
  updated_by,
  created_at,
  updated_at,
  programmes(name, code),
  batches(name),
  semesters(name),
  sections(name),
  subjects(name, code)
`.replace(/\s+/g, " ").trim();

function embedded(value: Embedded | Embedded[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

function nameOf(value: Embedded | Embedded[] | undefined) {
  return embedded(value)?.name?.trim() || "—";
}

function codeAndName(value: Embedded | Embedded[] | undefined) {
  const row = embedded(value);
  const name = row?.name?.trim();
  const code = row?.code?.trim();
  if (code && name) return `${code} — ${name}`;
  return name || code || "—";
}

function marksOf(value: number | string) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function mapAcademicAssessmentRow(row: AcademicAssessmentDbRow): AcademicAssessment | null {
  if (!isAcademicAssessmentType(row.assessment_type) || !isAcademicAssessmentStatus(row.status)) {
    return null;
  }
  return {
    id: row.id,
    institution_id: row.institution_id,
    programme_id: row.programme_id,
    batch_id: row.batch_id,
    semester_id: row.semester_id,
    section_id: row.section_id,
    subject_id: row.subject_id,
    title: row.title,
    assessment_type: row.assessment_type,
    status: row.status,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    maximum_marks: marksOf(row.maximum_marks),
    instructions: row.instructions,
    cancellation_reason: row.cancellation_reason,
    student_visible_at: row.student_visible_at,
    created_by: row.created_by,
    updated_by: row.updated_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function toAssessmentListItem(row: AcademicAssessmentDbRow): AssessmentListItem | null {
  if (!isAcademicAssessmentType(row.assessment_type) || !isAcademicAssessmentStatus(row.status)) {
    return null;
  }
  return {
    id: row.id,
    title: row.title,
    assessmentType: row.assessment_type,
    status: row.status,
    subjectLabel: codeAndName(row.subjects),
    programmeLabel: codeAndName(row.programmes),
    batchLabel: nameOf(row.batches),
    semesterLabel: nameOf(row.semesters),
    sectionLabel: nameOf(row.sections),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    maximumMarks: marksOf(row.maximum_marks),
    studentVisibleAt: row.student_visible_at,
    marksStatus:
      row.marks_status === "DRAFT" ||
      row.marks_status === "SUBMITTED" ||
      row.marks_status === "LOCKED"
        ? row.marks_status
        : null,
    resultsPublishedAt: row.results_published_at ?? null,
  };
}

export function toAssessmentDetail(row: AcademicAssessmentDbRow): AssessmentDetail | null {
  const item = toAssessmentListItem(row);
  if (!item) return null;
  return {
    ...item,
    programmeId: row.programme_id,
    batchId: row.batch_id,
    semesterId: row.semester_id,
    sectionId: row.section_id,
    subjectId: row.subject_id,
    instructions: row.instructions,
    cancellationReason: row.cancellation_reason,
    createdByLabel: null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toStudentAssessmentRecord(row: AcademicAssessmentDbRow): StudentAssessmentRecord | null {
  if (!isAcademicAssessmentType(row.assessment_type) || !isAcademicAssessmentStatus(row.status)) {
    return null;
  }
  return {
    id: row.id,
    institution_id: row.institution_id,
    programme_id: row.programme_id,
    batch_id: row.batch_id,
    semester_id: row.semester_id,
    section_id: row.section_id,
    subject_id: row.subject_id,
    title: row.title,
    assessment_type: row.assessment_type,
    status: row.status,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    maximum_marks: marksOf(row.maximum_marks),
    instructions: row.instructions,
    cancellation_reason: row.cancellation_reason,
    student_visible_at: row.student_visible_at,
    results_published_at: row.results_published_at ?? null,
    subjectLabel: codeAndName(row.subjects),
    programmeLabel: codeAndName(row.programmes),
    batchLabel: nameOf(row.batches),
    semesterLabel: nameOf(row.semesters),
    sectionLabel: nameOf(row.sections),
  };
}
