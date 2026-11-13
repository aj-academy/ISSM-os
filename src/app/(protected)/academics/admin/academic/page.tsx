import { AcademicWorkspace, type AcademicSetupView } from "@/components/academic/academic-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicMasters, listMasterOptions } from "@/server/services/academic-masters/list";
import {
  listAcademicHouses,
  listCampusAcademicsFaculty,
  listCampusSections,
  resolveSetupCampus,
  scopeSetupMasterOptions,
} from "@/server/services/academic-mapping/campus-setup";
import { ACADEMIC_TABS, type AcademicTab } from "@/types/academic-masters";
import type { AcademicHouseRecord, CampusFacultyOption, SetupCampus } from "@/types/academic-campus-setup";

export const dynamic = "force-dynamic";

function isAcademicTab(value: string | undefined): value is AcademicTab {
  return ACADEMIC_TABS.includes(value as AcademicTab);
}

function safeLoadMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

export default async function AcademicMastersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const rawTab = String(params.tab ?? "");
  const campusQuery = params.campus;
  const campusQueryId = typeof campusQuery === "string" ? campusQuery : null;
  // Batch is preserved in the data model but removed as a client-facing Setup subsection.
  const tab: AcademicSetupView =
    rawTab === "houses" || rawTab === "mentors"
      ? rawTab
      : rawTab === "batches"
        ? "academic-years"
        : isAcademicTab(rawTab)
          ? rawTab
          : "programmes";
  const query = parseListQuery({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status,
  });

  const configured = isPublicSupabaseConfigured();
  let rows: Record<string, string | number | null>[] = [];
  let total = 0;
  let loadError: string | undefined;
  let options: Awaited<ReturnType<typeof listMasterOptions>> = {
    programmes: [],
    academicYears: [],
    batches: [],
    semesters: [],
    sections: [],
    specializations: [],
    syllabusSubjectIds: [],
  };
  let setupCampus: SetupCampus | null = null;
  let houses: AcademicHouseRecord[] = [];
  let faculty: CampusFacultyOption[] = [];
  let sectionTeachers: Record<string, { facultyName: string; effectiveFrom: string }> = {};

  if (configured) {
    try {
      const [loadedOptions, campusResult] = await Promise.all([
        listMasterOptions(),
        resolveSetupCampus()
          .then((campus) => ({ campus, error: null as unknown }))
          .catch((error: unknown) => ({ campus: null, error })),
      ]);
      options = loadedOptions;
      if (campusResult.error) {
        options = { ...options, batches: [], sections: [] };
        if (tab === "houses" || tab === "mentors" || tab === "sections") {
          loadError = safeLoadMessage(campusResult.error, "Select a campus before campus-sensitive changes.");
        }
      } else {
        setupCampus = campusResult.campus;
        options = await scopeSetupMasterOptions(options);
      }

      if (!loadError && (tab === "houses" || tab === "mentors")) {
        houses = await listAcademicHouses();
        faculty = await listCampusAcademicsFaculty();
      } else if (!loadError && tab === "sections") {
        const list = await listCampusSections(query);
        rows = list.items;
        total = list.total;
        sectionTeachers = list.teachers;
        faculty = await listCampusAcademicsFaculty();
      } else if (tab !== "houses" && tab !== "mentors" && tab !== "sections") {
        const list = await listAcademicMasters(tab, query);
        rows = list.items as Record<string, string | number | null>[];
        total = list.total;
      }
    } catch (error) {
      loadError = safeLoadMessage(error, "Academic masters could not be loaded.");
    }
  }

  return (
    <AcademicWorkspace
      tab={tab}
      rows={rows}
      total={total}
      page={query.page}
      pageSize={query.pageSize}
      search={query.search}
      status={query.status}
      configured={configured}
      loadError={loadError}
      options={options}
      campusName={setupCampus?.name ?? null}
      campusQueryId={campusQueryId}
      houses={houses}
      faculty={faculty}
      sectionTeachers={sectionTeachers}
    />
  );
}
