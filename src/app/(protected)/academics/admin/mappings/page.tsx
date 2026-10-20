import { TeachingAssignmentsWorkspace } from "@/components/academic-mapping/teaching-assignments-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseMappingQuery } from "@/lib/mapping-query";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { isAcademicAdminSession } from "@/server/authz/academic-access";
import { listTeachingAssignments } from "@/server/services/academic-mapping/assignments";
import { listCampusAcademicsFaculty } from "@/server/services/academic-mapping/campus-setup";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { requireActiveUser } from "@/server/authz/require-user";

export const dynamic = "force-dynamic";

export default async function TeachingAssignmentsAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const session = await requireActiveUser();
  const params = await searchParams;
  const query = parseMappingQuery(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: TeachingAssignmentRow[] = [];
  let total = 0;
  const options = await listAcademicSelectOptions();
  let campusFaculty: Awaited<ReturnType<typeof listCampusAcademicsFaculty>> = [];
  const canManageClassTeacher = isAcademicAdminSession(session);

  if (configured) {
    try {
      const list = await listTeachingAssignments(query);
      items = list.items;
      total = list.total;
      if (canManageClassTeacher) {
        campusFaculty = await listCampusAcademicsFaculty();
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Teaching assignments could not be loaded.";
    }
  }

  return (
    <TeachingAssignmentsWorkspace
      basePath="/academics/admin/mappings"
      query={query}
      items={items}
      total={total}
      loadError={loadError}
      configured={configured}
      canManageClassTeacher={canManageClassTeacher}
      options={options}
      campusFaculty={campusFaculty}
    />
  );
}
