import type { FacultyStatus, StudentStatus } from "@/types/people";

export function userStatusForStudent(status: StudentStatus) {
  return status === "ACTIVE" ? "ACTIVE" : "INACTIVE";
}

export function userStatusForFaculty(status: FacultyStatus) {
  return status === "ACTIVE" ? "ACTIVE" : "INACTIVE";
}
