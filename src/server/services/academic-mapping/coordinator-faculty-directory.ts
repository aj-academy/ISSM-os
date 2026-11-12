import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireMappingManager } from "@/server/authz/academic-access";
import { listFacultyMappingOptions } from "@/server/services/academic-mapping/faculty-selector";
import { listTeachingAssignments } from "@/server/services/academic-mapping/assignments";

export type CoordinatorFacultyDirectoryRow = {
  facultyProfileId: string;
  employeeId: string;
  fullName: string;
  department: string | null;
  designation: string | null;
  status: "ACTIVE";
  activeAssignmentCount: number;
  assignedClasses: string[];
};

/**
 * Read-only faculty directory for Faculty Coordinators.
 * Uses existing mapping-manager faculty options (campus RPC) plus active teaching
 * assignments already scoped by Coordinator mapping services. No RBAC/RLS changes.
 */
export async function listCoordinatorFacultyDirectory(): Promise<CoordinatorFacultyDirectoryRow[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  await requireMappingManager();

  const [faculty, assignments] = await Promise.all([
    listFacultyMappingOptions(),
    listTeachingAssignments({
      page: 1,
      pageSize: 200,
      search: "",
      status: "ACTIVE",
      assignmentType: "ALL",
    }),
  ]);

  const byFaculty = new Map<
    string,
    { count: number; classes: Set<string> }
  >();

  for (const row of assignments.items) {
    const id = row.facultyProfileId;
    if (!id) continue;
    const current = byFaculty.get(id) ?? { count: 0, classes: new Set<string>() };
    current.count += 1;
    const subjectPart =
      row.assignmentType === "CLASS_TEACHER"
        ? "Class Teacher"
        : row.subjectName && row.subjectName !== "—"
          ? row.subjectName
          : "Subject";
    const classPart = [row.programmeName, row.batchName, row.semesterName, row.sectionName]
      .filter((part) => part && part !== "—")
      .join(" · ");
    current.classes.add(classPart ? `${subjectPart} — ${classPart}` : subjectPart);
    byFaculty.set(id, current);
  }

  return faculty
    .map((person) => {
      const stats = byFaculty.get(person.facultyProfileId);
      return {
        facultyProfileId: person.facultyProfileId,
        employeeId: person.employeeId,
        fullName: person.fullName,
        department: person.department,
        designation: person.designation,
        status: "ACTIVE" as const,
        activeAssignmentCount: stats?.count ?? 0,
        assignedClasses: stats ? [...stats.classes].sort() : [],
      };
    })
    .sort((left, right) => left.fullName.localeCompare(right.fullName));
}

export async function listCoordinatorFacultyDirectoryOrThrow() {
  try {
    return await listCoordinatorFacultyDirectory();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("INTERNAL_ERROR", "Faculty could not be loaded.");
  }
}
