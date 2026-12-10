import { redirect } from "next/navigation";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/** Compatibility redirect — Faculty Assignments lives in Academic Setup. */
export default async function TeachingAssignmentsAdminRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const params = await searchParams;
  const next = new URLSearchParams();
  next.set("tab", "faculty-assignments");
  for (const key of [
    "programmeId",
    "academicYearId",
    "sectionId",
    "batchId",
    "semesterId",
    "subjectId",
    "facultyProfileId",
  ] as const) {
    const value = params[key];
    const raw = Array.isArray(value) ? value[0] : value;
    if (raw) next.set(key, raw);
  }
  redirect(`/academics/admin/academic?${next.toString()}`);
}
