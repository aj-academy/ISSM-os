/**
 * Academic Teaching Materials — faculty distribution to assigned class sections.
 * Separate from personal academic_documents and document compliance.
 */

import { ACADEMIC_DOCUMENTS_BUCKET } from "@/types/academic-documents";

export const ACADEMIC_TEACHING_MATERIAL_CATEGORIES = [
  "LECTURE_NOTES",
  "ASSIGNMENT",
  "READING",
  "SLIDES",
  "REFERENCE",
  "OTHER",
] as const;
export type AcademicTeachingMaterialCategory =
  (typeof ACADEMIC_TEACHING_MATERIAL_CATEGORIES)[number];

export const ACADEMIC_TEACHING_MATERIAL_CATEGORY_LABELS: Record<
  AcademicTeachingMaterialCategory,
  string
> = {
  LECTURE_NOTES: "Lecture notes",
  ASSIGNMENT: "Assignment",
  READING: "Reading",
  SLIDES: "Slides",
  REFERENCE: "Reference",
  OTHER: "Other",
};

export const ACADEMIC_TEACHING_MATERIAL_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "UNPUBLISHED",
  "ARCHIVED",
] as const;
export type AcademicTeachingMaterialStatus =
  (typeof ACADEMIC_TEACHING_MATERIAL_STATUSES)[number];

export const ACADEMIC_TEACHING_MATERIAL_STATUS_LABELS: Record<
  AcademicTeachingMaterialStatus,
  string
> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  UNPUBLISHED: "Unpublished",
  ARCHIVED: "Archived",
};

export const ACADEMIC_TEACHING_MATERIALS_ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
] as const;
export type AcademicTeachingMaterialAllowedMime =
  (typeof ACADEMIC_TEACHING_MATERIALS_ALLOWED_MIME_TYPES)[number];

export const ACADEMIC_TEACHING_MATERIALS_MIME_EXTENSIONS: Record<
  AcademicTeachingMaterialAllowedMime,
  readonly string[]
> = {
  "application/pdf": [".pdf"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "application/msword": [".doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.ms-powerpoint": [".ppt"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
  "text/plain": [".txt"],
};

export const ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_MB = 20;
export const ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_BYTES =
  ACADEMIC_TEACHING_MATERIALS_MAX_FILE_SIZE_MB * 1024 * 1024;

/** Reuse the academic-documents private bucket; teaching paths use `/teaching/`. */
export const ACADEMIC_TEACHING_MATERIALS_BUCKET = ACADEMIC_DOCUMENTS_BUCKET;

export const ACADEMIC_TEACHING_MATERIALS_SIGNED_URL_TTL_SECONDS = 120;

export type AcademicTeachingMaterialListRow = {
  id: string;
  institutionId: string;
  facultyProfileId: string;
  facultyName: string | null;
  subjectId: string;
  subjectName: string;
  programmeId: string;
  programmeName: string;
  batchId: string;
  batchName: string;
  semesterId: string;
  semesterName: string;
  title: string;
  description: string | null;
  category: AcademicTeachingMaterialCategory;
  mimeType: string;
  fileName: string;
  fileSizeBytes: number;
  status: AcademicTeachingMaterialStatus;
  sectionNames: string[];
  assignmentIds: string[];
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AcademicTeachingMaterialUploadInput = {
  title: string;
  description?: string | null;
  category: AcademicTeachingMaterialCategory;
  subjectId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  assignmentIds: string[];
  publish: boolean;
  fileName: string;
  mimeType: string;
  byteSize: number;
};

export type AcademicTeachingMaterialDraftUpdateInput = {
  materialId: string;
  title: string;
  description?: string | null;
  category: AcademicTeachingMaterialCategory;
  assignmentIds?: string[] | null;
};

export type AcademicTeachingMaterialAssignmentOption = {
  assignmentId: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string | null;
  programmeId: string;
  programmeName: string;
  batchId: string;
  batchName: string;
  semesterId: string;
  semesterName: string;
  sectionId: string;
  sectionName: string;
};

export type AcademicTeachingMaterialKpiSummary = {
  total: number;
  draft: number;
  published: number;
  archived: number;
};

export type AcademicTeachingMaterialListFilters = {
  q?: string;
  status?: AcademicTeachingMaterialStatus | "ALL";
  subjectId?: string | "ALL";
  page?: number;
  pageSize?: number;
};
