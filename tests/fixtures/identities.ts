export const TEST_IDENTITIES = {
  superAdmin: { key: "superAdmin", role: "SUPER_ADMIN" },
  coordinatorProgrammeA: { key: "coordinatorProgrammeA", role: "FACULTY_COORDINATOR" },
  coordinatorProgrammeB: { key: "coordinatorProgrammeB", role: "FACULTY_COORDINATOR" },
  facultyA: { key: "facultyA", role: "FACULTY" },
  facultyB: { key: "facultyB", role: "FACULTY" },
  studentA: { key: "studentA", role: "STUDENT" },
  studentB: { key: "studentB", role: "STUDENT" },
  inactiveStudent: { key: "inactiveStudent", role: "STUDENT", status: "INACTIVE" },
} as const;
