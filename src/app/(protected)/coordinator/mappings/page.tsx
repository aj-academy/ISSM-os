import { TeachingAssignmentsWorkspace } from "@/components/academic-mapping/teaching-assignments-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseMappingQuery } from "@/lib/mapping-query";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listTeachingAssignments } from "@/server/services/academic-mapping/assignments";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";

export const dynamic = "force-dynamic";

export default async function TeachingAssignmentsCoordinatorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const query = parseMappingQuery(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: TeachingAssignmentRow[] = [];
  let total = 0;
  const options = await listAcademicSelectOptions();

  if (configured) {
    try {
      const list = await listTeachingAssignments(query);
      items = list.items;
      total = list.total;
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Teaching assignments could not be loaded.";
    }
  }

  return (
    <TeachingAssignmentsWorkspace
      basePath="/academics/coordinator/mappings"
      query={query}
      items={items}
      total={total}
      loadError={loadError}
      configured={configured}
      canManageClassTeacher={false}
      options={options}
      campusFaculty={[]}
    />
  );
}
