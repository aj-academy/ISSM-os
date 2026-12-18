import { AcademicWorkspace, type AcademicSetupView } from "@/components/academic/academic-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import {
  listAcademicMasters,
  listSetupDisplayOptions,
} from "@/server/services/academic-masters/list";
import { listDeletedAcademicSetupRecords } from "@/server/services/academic-masters/write";
import {
  listAcademicHouses,
  listCampusAcademicsFaculty,
  listCampusSections,
  resolveSetupCampus,
  scopeSetupMasterOptions,
} from "@/server/services/academic-mapping/campus-setup";
import { listTeachingAssignments } from "@/server/services/academic-mapping/assignments";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import {
  ACADEMIC_TABS,
  type AcademicTab,
  type DeletedAcademicSetupRecord,
} from "@/types/academic-masters";
import type { TeachingAssignmentRow } from "@/lib/teaching-assignments";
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
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const deskAuthPromise = resolveSoftDeskAuthStamp(session, {
    role: "MODULE_ADMIN",
    campusId: typeof (await searchParams).campus === "string" ? (await searchParams).campus as string : undefined,
  });
  const params = await searchParams;
  const rawTab = String(params.tab ?? "");
  const campusQuery = params.campus;
  const campusQueryId = typeof campusQuery === "string" ? campusQuery : null;
  // Batch is preserved in the data model but removed as a client-facing Setup subsection.
  const tab: AcademicSetupView =
    rawTab === "faculty-assignments" ||
    rawTab === "houses" ||
    rawTab === "mentors" ||
    rawTab === "deleted-records"
      ? rawTab
      : rawTab === "batches"
        ? "academic-years"
        : isAcademicTab(rawTab)
          ? rawTab
          : "programmes";
  const paramText = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : "";
  const query = parseListQuery({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status,
  });
  const assignmentStatus =
    String(params.status ?? "ACTIVE").toUpperCase() === "ENDED"
      ? ("ENDED" as const)
      : String(params.status ?? "ACTIVE").toUpperCase() === "ALL"
        ? ("ALL" as const)
        : ("ACTIVE" as const);
  const assignmentFilters = {
    page: query.page,
    pageSize: query.pageSize,
    search: query.search,
    status: assignmentStatus,
    programmeId: paramText(params.programmeId),
    academicYearId: paramText(params.academicYearId),
    semesterId: paramText(params.semesterId),
    sectionId: paramText(params.sectionId),
    subjectId: paramText(params.subjectId),
    facultyProfileId: paramText(params.facultyProfileId),
  };

  const configured = isPublicSupabaseConfigured();
  let rows: Record<string, string | number | null>[] = [];
  let total = 0;
  let loadError: string | undefined;
  let options: Awaited<ReturnType<typeof listSetupDisplayOptions>> = {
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
  let deletedRecords: DeletedAcademicSetupRecord[] = [];
  let sectionTeachers: Record<string, { facultyName: string; effectiveFrom: string }> = {};
  let initialAssignments: TeachingAssignmentRow[] = [];
  let initialAssignmentsTotal = 0;
  let assignmentOptions = {
    campusId: null as string | null,
    faculty: [] as Array<{ id: string; label: string }>,
    programmes: [] as Array<{ id: string; label: string }>,
    academicYears: [] as Array<{ id: string; label: string }>,
    batches: [] as Array<{ id: string; label: string; programmeId: string; academicYearId: string | null }>,
    semesters: [] as Array<{ id: string; label: string; programmeId: string; sequenceNo?: number }>,
    sections: [] as Array<{
      id: string;
      label: string;
      batchId: string;
      semesterId: string;
      academicYearId: string | null;
      programmeId?: string;
    }>,
    subjects: [] as Array<{ id: string; label: string; programmeId?: string; semesterId?: string | null }>,
  };

  if (configured) {
    try {
      const masterTab =
        tab === "faculty-assignments" ||
        tab === "houses" ||
        tab === "mentors" ||
        tab === "deleted-records"
          ? null
          : tab;
      // Tab-scoped display options + campus + list in parallel where independent.
      // Sections batches are campus-filtered inside listSetupDisplayOptions (no scope hop).
      const campusPromise = resolveSetupCampus()
        .then((campus) => ({ campus, error: null as unknown }))
        .catch((error: unknown) => ({ campus: null as SetupCampus | null, error }));
      const optionsPromise = masterTab
        ? listSetupDisplayOptions(masterTab)
        : Promise.resolve(options);

      if (tab === "faculty-assignments") {
        // Isolate assignment rows from filter-option lookups so a dropdown failure
        // cannot surface as "Unable to load faculty assignments".
        const [campusResult, assignmentsResult, optionsResult] = await Promise.all([
          campusPromise,
          listTeachingAssignments({
            page: assignmentFilters.page,
            pageSize: assignmentFilters.pageSize,
            search: assignmentFilters.search,
            status: assignmentFilters.status,
            assignmentType: "SUBJECT",
            programmeId: assignmentFilters.programmeId || undefined,
            academicYearId: assignmentFilters.academicYearId || undefined,
            semesterId: assignmentFilters.semesterId || undefined,
            sectionId: assignmentFilters.sectionId || undefined,
            subjectId: assignmentFilters.subjectId || undefined,
            facultyProfileId: assignmentFilters.facultyProfileId || undefined,
          })
            .then((loaded) => ({ ok: true as const, loaded }))
            .catch((error: unknown) => ({ ok: false as const, error })),
          listAcademicSelectOptions()
            .then((loaded) => ({ ok: true as const, loaded }))
            .catch((error: unknown) => ({ ok: false as const, error })),
        ]);
        if (campusResult.error) {
          loadError = safeLoadMessage(
            campusResult.error,
            "Select a campus before campus-sensitive changes.",
          );
        } else {
          setupCampus = campusResult.campus;
        }
        if (assignmentsResult.ok) {
          initialAssignments = assignmentsResult.loaded.items;
          initialAssignmentsTotal = assignmentsResult.loaded.total;
        } else {
          loadError = safeLoadMessage(
            assignmentsResult.error,
            "Faculty assignments could not be loaded.",
          );
        }
        if (optionsResult.ok) {
          assignmentOptions = optionsResult.loaded;
        }
        // Options failure must not blank the assignments table; filters degrade gracefully.
      } else if (tab === "houses") {
        const [campusResult, houseRows] = await Promise.all([
          campusPromise,
          listAcademicHouses(),
        ]);
        if (campusResult.error) {
          loadError = safeLoadMessage(
            campusResult.error,
            "Select a campus before campus-sensitive changes.",
          );
        } else {
          setupCampus = campusResult.campus;
        }
        houses = houseRows;
      } else if (tab === "mentors") {
        const [campusResult, houseRows, facultyRows] = await Promise.all([
          campusPromise,
          listAcademicHouses(),
          listCampusAcademicsFaculty(),
        ]);
        if (campusResult.error) {
          loadError = safeLoadMessage(
            campusResult.error,
            "Select a campus before campus-sensitive changes.",
          );
        } else {
          setupCampus = campusResult.campus;
        }
        houses = houseRows;
        faculty = facultyRows;
      } else if (tab === "deleted-records") {
        const [campusResult, deletedRows] = await Promise.all([
          campusPromise,
          listDeletedAcademicSetupRecords(),
        ]);
        if (campusResult.error) {
          loadError = safeLoadMessage(
            campusResult.error,
            "Select a campus before campus-sensitive changes.",
          );
        } else {
          setupCampus = campusResult.campus;
        }
        deletedRecords = deletedRows;
      } else if (tab === "sections") {
        // Faculty options for class-teacher assign are loaded when the panel opens
        // (not on ordinary sections table navigation). Soft JSON path already omits faculty.
        const [loadedOptions, campusResult, list] = await Promise.all([
          optionsPromise,
          campusPromise,
          listCampusSections(query),
        ]);
        options = loadedOptions;
        if (campusResult.error) {
          loadError = safeLoadMessage(
            campusResult.error,
            "Select a campus before campus-sensitive changes.",
          );
        } else {
          setupCampus = campusResult.campus;
        }
        if (!loadError) {
          rows = list.items;
          total = list.total;
          sectionTeachers = list.teachers;
          faculty = [];
        }
      } else if (masterTab) {
        const [loadedOptions, campusResult, list] = await Promise.all([
          optionsPromise,
          campusPromise,
          listAcademicMasters(masterTab, query),
        ]);
        options = loadedOptions;
        if (!campusResult.error) setupCampus = campusResult.campus;
        // Non-section tabs may still need campus-scoped cohort labels for years/semesters.
        if (
          !campusResult.error &&
          (masterTab === "academic-years" || masterTab === "semesters") &&
          options.batches.length > 0
        ) {
          options = await scopeSetupMasterOptions(options);
        }
        rows = list.items as Record<string, string | number | null>[];
        total = list.total ?? 0;
      }
    } catch (error) {
      loadError = safeLoadMessage(error, "Academic masters could not be loaded.");
    }
  }

  const deskAuth = await deskAuthPromise;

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
      deletedRecords={deletedRecords}
      sectionTeachers={sectionTeachers}
      deskAuthKey={deskAuth.authKey}
      initialAssignments={initialAssignments}
      initialAssignmentsTotal={initialAssignmentsTotal}
      assignmentFilters={assignmentFilters}
      assignmentOptions={assignmentOptions}
    />
  );
}
