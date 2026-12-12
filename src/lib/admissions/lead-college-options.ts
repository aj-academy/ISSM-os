/**
 * Static dropdown options for prior-college fields on manual lead create.
 * Closed lists keep Add Lead fast (no catalogue fetch). "Other" allows free text.
 */

export const ADMISSION_LEAD_COLLEGE_NAME_OPTIONS = [
  "Anna University",
  "University of Madras",
  "SRM Institute of Science and Technology",
  "VIT University",
  "Amrita Vishwa Vidyapeetham",
  "Loyola College",
  "Presidency College",
  "Ethiraj College",
  "Stella Maris College",
  "DG Vaishnav College",
  "Madras Christian College",
  "PSG College of Arts and Science",
  "Bharathiar University",
  "Bharathidasan University",
  "Other",
] as const;

export const ADMISSION_LEAD_COLLEGE_DEGREE_OPTIONS = [
  "BBA",
  "B.Com",
  "B.A",
  "B.Sc",
  "B.E / B.Tech",
  "BCA",
  "B.Pharm",
  "MBA",
  "M.Com",
  "M.A",
  "M.Sc",
  "MCA",
  "Diploma",
  "Other",
] as const;

export type AdmissionLeadCollegeNameOption =
  (typeof ADMISSION_LEAD_COLLEGE_NAME_OPTIONS)[number];
export type AdmissionLeadCollegeDegreeOption =
  (typeof ADMISSION_LEAD_COLLEGE_DEGREE_OPTIONS)[number];

export const ADMISSION_LEAD_COLLEGE_OTHER = "Other";
