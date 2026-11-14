import { redirect } from "next/navigation";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/** Compatibility redirect — subject/faculty allocation lives on Timetable. */
export default async function TeachingAssignmentsAdminRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const params = await searchParams;
  const next = new URLSearchParams();
  for (const key of ["programmeId", "academicYearId", "sectionId", "batchId", "semesterId"] as const) {
    const value = params[key];
    const raw = Array.isArray(value) ? value[0] : value;
    if (raw) next.set(key, raw);
  }
  const qs = next.toString();
  redirect(qs ? `/academics/admin/timetable?${qs}` : "/academics/admin/timetable");
}
