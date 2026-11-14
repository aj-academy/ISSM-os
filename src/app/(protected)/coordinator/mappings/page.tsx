import { redirect } from "next/navigation";
import { schedulingHref } from "@/lib/academic-scheduling";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/** Compatibility redirect — Teaching Assignments lives in Academic Scheduling. */
export default async function TeachingAssignmentsCoordinatorRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const first = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;
  redirect(
    schedulingHref(
      "/academics/coordinator/scheduling",
      "allocate",
      {
        programmeId: first(params.programmeId) ?? "",
        academicYearId: first(params.academicYearId) ?? "",
        batchId: first(params.batchId) ?? "",
        semesterId: first(params.semesterId) ?? "",
        sectionId: first(params.sectionId) ?? "",
      },
      {
        status: first(params.status),
        assignmentType: first(params.assignmentType),
        search: first(params.search),
      },
    ),
  );
}
