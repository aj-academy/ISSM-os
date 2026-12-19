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
  students: AcademicHouseStudentRow[];
};

export type AcademicHouseStudentRow = {
  assignmentId: string;
  studentProfileId: string;
  registerNumber: string;
  fullName: string;
  status: string;
  officialEmail: string | null;
  effectiveFrom: string | null;
};

export type HouseAssignableStudentOption = {
  studentProfileId: string;
  registerNumber: string;
  fullName: string;
  currentHouseId: string | null;
  currentHouseName: string | null;
};

export type FacultyClassTeacherSectionRoster = {
  classTeacherAssignmentId: string;
  sectionId: string;
  sectionName: string;
  campusName: string;
  label: string;
  studentCount: number;
  students: AcademicHouseStudentRow[];
};

export type FacultyMenteeRoster = {
  mentorAssignmentId: string;
  houseId: string;
  houseCode: string;
  houseName: string;
  campusName: string;
  studentCount: number;
  students: AcademicHouseStudentRow[];
};
