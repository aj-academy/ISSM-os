import type { MarksEligibleAssessmentRow } from "@/lib/academic/marks-ui";
import {
  MARKS_DEMO_ID_PREFIX,
  isMarksDemoId,
  type MarksDemoBoardRow,
} from "@/lib/academic/marks-demo-board-public";

export {
  MARKS_DEMO_ID_PREFIX,
  isMarksDemoId,
  type MarksDemoBoardRow,
} from "@/lib/academic/marks-demo-board-public";

/** Shape used by the server hub loader / older sheet-row path. */
export type MarksHubSheetRow = {
  id: string;
  studentName: string;
  registerNumber: string;
  programmeLabel: string;
  programmeCode?: string;
  sectionLabel: string;
  subjectLabel: string;
  assessmentTitle: string;
  assessmentType: string;
  assessmentId: string;
  facultyLabel: string;
  marksObtained: number | null;
  maximumMarks: number;
  entryStatus: MarksDemoBoardRow["entryStatus"];
  isDemo: boolean;
};

/** Synthetic Faculty → Admin marks board for localhost preview only. */
export function buildMarksDemoBoardRows(): MarksDemoBoardRow[] {
  const students = [
    ["Aisha Khan", "DEMO25001"],
    ["Rohan Mehta", "DEMO25002"],
    ["Priya Nair", "DEMO25003"],
    ["Arjun Patel", "DEMO25004"],
    ["Sneha Iyer", "DEMO25005"],
    ["Vikram Rao", "DEMO25006"],
    ["Neha Sharma", "DEMO25007"],
    ["Karan Joshi", "DEMO25008"],
    ["Ananya Das", "DEMO25009"],
    ["Rahul Verma", "DEMO25010"],
    ["Meera Pillai", "DEMO25011"],
    ["Siddharth Roy", "DEMO25012"],
  ] as const;

  const rows: MarksDemoBoardRow[] = [];
  let i = 0;
  for (const [name, reg] of students) {
    const mba = i % 2 === 0;
    const present = i % 5 !== 4;
    const evaluated = i % 7 !== 6;
    rows.push({
      id: `${MARKS_DEMO_ID_PREFIX}row-${i + 1}`,
      studentName: name,
      registerNumber: reg,
      programmeLabel: mba ? "MBA" : "PGPM",
      sectionLabel: mba ? "A" : "P1",
      subjectLabel: mba ? "Financial Accounting" : "Strategic Leadership",
      assessmentTitle: mba ? "Monthly Test 1" : "PGPM Examination",
      assessmentType: mba ? "INTERNAL_TEST" : "INTERNAL_TEST",
      facultyName: mba ? "Dr. Anita Bose" : "Prof. David Chen",
      marksObtained: !present ? null : !evaluated ? null : 55 + ((i * 7) % 40),
      maximumMarks: 100,
      entryStatus: !present ? "ABSENT" : !evaluated ? "NOT_EVALUATED" : "PRESENT",
      workflowStatus: i % 3 === 0 ? "LOCKED" : i % 3 === 1 ? "SUBMITTED" : "DRAFT",
      resultsPublished: i % 3 === 0 && i % 2 === 0,
    });
    i += 1;
  }

  rows.push(
    {
      id: `${MARKS_DEMO_ID_PREFIX}row-13`,
      studentName: "Imran Ali",
      registerNumber: "DEMO25013",
      programmeLabel: "MBA",
      sectionLabel: "B",
      subjectLabel: "Marketing Management",
      assessmentTitle: "MBA Semester Examination",
      assessmentType: "PROJECT",
      facultyName: "Dr. Anita Bose",
      marksObtained: null,
      maximumMarks: 50,
      entryStatus: "ABSENT",
      workflowStatus: "SUBMITTED",
      resultsPublished: false,
    },
    {
      id: `${MARKS_DEMO_ID_PREFIX}row-14`,
      studentName: "Kavya Menon",
      registerNumber: "DEMO25014",
      programmeLabel: "PGPM",
      sectionLabel: "P1",
      subjectLabel: "Strategic Leadership",
      assessmentTitle: "Practical Review",
      assessmentType: "PRACTICAL",
      facultyName: "Prof. David Chen",
      marksObtained: null,
      maximumMarks: 40,
      entryStatus: "WITHHELD",
      workflowStatus: "LOCKED",
      resultsPublished: false,
    },
    {
      id: `${MARKS_DEMO_ID_PREFIX}row-15`,
      studentName: "Dev Kapoor",
      registerNumber: "DEMO25015",
      programmeLabel: "MBA",
      sectionLabel: "A",
      subjectLabel: "Financial Accounting",
      assessmentTitle: "Model Exam",
      assessmentType: "MODEL_EXAM",
      facultyName: "Dr. Anita Bose",
      marksObtained: 78,
      maximumMarks: 100,
      entryStatus: "PRESENT",
      workflowStatus: "LOCKED",
      resultsPublished: true,
    },
  );

  return rows;
}

export function buildMarksDemoEligibleAssessments(): MarksEligibleAssessmentRow[] {
  return [
    {
      id: `${MARKS_DEMO_ID_PREFIX}asmt-1`,
      title: "Internal Test 1",
      assessmentType: "INTERNAL_TEST",
      subjectLabel: "Financial Accounting",
      sectionLabel: "A",
      programmeLabel: "MBA",
      programmeCode: "MBA",
      batchLabel: "2025",
      semesterLabel: "Sem 1",
      startsAt: "2026-10-01T04:30:00.000Z",
      maximumMarks: 100,
      marksStatus: "SUBMITTED",
      resultsPublishedAt: null,
    },
    {
      id: `${MARKS_DEMO_ID_PREFIX}asmt-2`,
      title: "Module Quiz 2",
      assessmentType: "QUIZ",
      subjectLabel: "Strategic Leadership",
      sectionLabel: "P1",
      programmeLabel: "PGPM",
      programmeCode: "PGPM",
      batchLabel: "2025",
      semesterLabel: "Term 2",
      startsAt: "2026-10-08T04:30:00.000Z",
      maximumMarks: 100,
      marksStatus: "DRAFT",
      resultsPublishedAt: null,
    },
    {
      id: `${MARKS_DEMO_ID_PREFIX}asmt-3`,
      title: "Assignment 1",
      assessmentType: "ASSIGNMENT",
      subjectLabel: "Marketing Management",
      sectionLabel: "B",
      programmeLabel: "MBA",
      programmeCode: "MBA",
      batchLabel: "2025",
      semesterLabel: "Sem 1",
      startsAt: "2026-10-12T04:30:00.000Z",
      maximumMarks: 50,
      marksStatus: "LOCKED",
      resultsPublishedAt: null,
    },
  ];
}

export const MARKS_DEMO_FIXTURES: MarksHubSheetRow[] = buildMarksDemoBoardRows().map((row) => ({
  id: row.id,
  studentName: row.studentName,
  registerNumber: row.registerNumber,
  programmeLabel: row.programmeLabel,
  sectionLabel: row.sectionLabel,
  subjectLabel: row.subjectLabel,
    assessmentTitle: row.assessmentTitle,
    assessmentType: row.assessmentType,
    assessmentId: `${MARKS_DEMO_ID_PREFIX}asmt-${row.assessmentType}`,
  facultyLabel: row.facultyName,
  marksObtained: row.marksObtained,
  maximumMarks: row.maximumMarks,
  entryStatus: row.entryStatus,
  isDemo: true,
}));

export function assertMarksDemoFixtureShape(rows: readonly MarksHubSheetRow[] = MARKS_DEMO_FIXTURES) {
  const programmes = new Set(rows.map((r) => r.programmeLabel));
  const subjects = new Set(rows.map((r) => r.subjectLabel));
  const faculty = new Set(rows.map((r) => r.facultyLabel));
  const assessments = new Set(rows.map((r) => r.assessmentTitle));
  const students = new Set(rows.map((r) => r.registerNumber));
  const statuses = new Set(rows.map((r) => r.entryStatus));

  return {
    rowCount: rows.length,
    studentCount: students.size,
    programmeCount: programmes.size,
    subjectCount: subjects.size,
    facultyCount: faculty.size,
    assessmentCount: assessments.size,
    hasPresent: statuses.has("PRESENT"),
    hasAbsent: statuses.has("ABSENT"),
    hasNotEvaluated: statuses.has("NOT_EVALUATED"),
    allDemoIds: rows.every((r) => r.isDemo && isMarksDemoId(r.id)),
    fakeRegisterNumbers: [...students].every((reg) => /^DEMO/i.test(reg)),
  };
}
