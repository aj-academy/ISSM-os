import type { CampusFacultyOption, ClassTeacherSnapshot } from "@/types/academic-campus-setup";
import type { FacultyMappingOption } from "@/types/dashboard";

export type SectionSubjectFacultyRow = {
  subjectId: string;
  code: string;
  name: string;
  assignmentId: string | null;
  facultyProfileId: string | null;
  facultyName: string | null;
  facultyEmployeeId: string | null;
};

export type SectionFacultyAllocationContext = {
  sectionId: string;
  sectionName: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  classTeacher: ClassTeacherSnapshot | null;
  subjects: SectionSubjectFacultyRow[];
  classTeacherOptions: CampusFacultyOption[];
  subjectFacultyOptions: FacultyMappingOption[];
};
