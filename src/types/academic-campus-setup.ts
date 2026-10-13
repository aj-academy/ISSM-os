export type SetupCampus = {
  id: string;
  code: string;
  name: string;
};

export type CampusFacultyOption = {
  userId: string;
  fullName: string;
  employeeId: string | null;
};

export type HouseMentorSnapshot = {
  assignmentId: string;
  facultyUserId: string;
  facultyName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: "ACTIVE" | "CLOSED";
};

export type AcademicHouseRecord = {
  id: string;
  campusId: string;
  campusName: string;
  code: string;
  name: string;
  status: "ACTIVE" | "INACTIVE";
  displayOrder: number;
  studentCount: number;
  mentor: HouseMentorSnapshot | null;
  mentorHistory: HouseMentorSnapshot[];
};

export type ClassTeacherSnapshot = {
  assignmentId: string;
  facultyUserId: string;
  facultyName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: "ACTIVE" | "CLOSED";
};

export type SectionClassTeacherDetail = {
  sectionId: string;
  sectionName: string;
  campusId: string;
  current: ClassTeacherSnapshot | null;
  history: ClassTeacherSnapshot[];
};
