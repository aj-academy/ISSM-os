import { redirect } from "next/navigation";
import { schedulingHref } from "@/lib/academic-scheduling";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/** Compatibility redirect — Timetable lives in Academic Scheduling. */
export default async function AcademicsAdminTimetableRedirectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const params = await searchParams;
  const first = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;
  redirect(
    schedulingHref(
      "/academics/admin/scheduling",
      "timetable",
      {
        programmeId: first(params.programmeId) ?? "",
        academicYearId: first(params.academicYearId) ?? "",
        batchId: first(params.batchId) ?? "",
        semesterId: first(params.semesterId) ?? "",
        sectionId: first(params.sectionId) ?? "",
      },
      {
        week: first(params.week),
        view: first(params.view),
      },
    ),
  );
}
