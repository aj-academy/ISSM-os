import { redirect } from "next/navigation";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/** Historical Academic Scheduling entry — allocation lives on Timetable. */
export default async function CoordinatorSchedulingRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const next = new URLSearchParams();
  for (const key of ["programmeId", "academicYearId", "sectionId", "week", "batchId", "semesterId"] as const) {
    const value = params[key];
    const raw = Array.isArray(value) ? value[0] : value;
    if (raw) next.set(key, raw);
  }
  const qs = next.toString();
  redirect(qs ? `/academics/coordinator/timetable?${qs}` : "/academics/coordinator/timetable");
}
