/** Client-safe marks demo contracts (no server-only imports). */

export const LOCAL_DEMO_BANNER = "Demo Data — Local Preview Only";

export const MARKS_DEMO_ID_PREFIX = "demo-marks-";

export type MarksDemoBoardRow = {
  id: string;
  studentName: string;
  registerNumber: string;
  programmeLabel: string;
  sectionLabel: string;
  subjectLabel: string;
  assessmentTitle: string;
  assessmentType: string;
  facultyName: string;
  marksObtained: number | null;
  maximumMarks: number;
  entryStatus: "PRESENT" | "ABSENT" | "NOT_EVALUATED" | "WITHHELD";
  workflowStatus: "DRAFT" | "SUBMITTED" | "LOCKED";
  resultsPublished: boolean;
};

export function isMarksDemoId(id: string | null | undefined) {
  return String(id ?? "").startsWith(MARKS_DEMO_ID_PREFIX);
}
