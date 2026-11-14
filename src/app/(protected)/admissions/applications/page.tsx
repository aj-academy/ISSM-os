import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsApplicationsWorkspace } from "@/components/admissions/applications-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  commandCenterListSuppressions,
  isCommandCenterFilterEmpty,
  parseCommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { admissionsApplicationsListQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { searchApplicants } from "@/server/services/admissions/applicants";
import {
  listApplications,
  listOpenOfferingsForApplications,
  getOperationalCampus,
} from "@/server/services/admissions/applications";
import {
  listActiveOfferingUniversityOptions,
  listAwardingUniversities,
} from "@/server/services/admissions/awarding-universities";
import { applicationsScopeLabel } from "@/server/services/admissions/business-journey-analytics";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { ApplicationsOperationsAnalyticsViewModel } from "@/components/admissions/applications-ops-analytics-view";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsApplicationsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionsApplicationsListQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    status: first(params.status),
    cycleId: first(params.cycleId),
    intakeId: first(params.intakeId),
    programmeId: first(params.programmeId),
    offeringId: first(params.offeringId),
    awardingUniversityId: first(params.awardingUniversityId),
    businessRound: first(params.businessRound),
    reachedRound: first(params.reachedRound),
    roundStatus: first(params.roundStatus),
  });
  const applicantSearch = (first(params.applicantSearch) ?? "").trim().slice(0, 80);
  const initialMode = first(params.mode) === "new" ? "new" : "list";

  let loadError: string | undefined;
  let applications = {
    rows: [] as Awaited<ReturnType<typeof listApplications>>["rows"],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
  };
  let openOfferings: Awaited<ReturnType<typeof listOpenOfferingsForApplications>> = [];
  let searchedApplicants: Awaited<ReturnType<typeof searchApplicants>>["rows"] = [];
  let cycles: Array<{
    id: string;
    institution_id: string;
    code: string;
    name: string;
    academic_year_label: string;
    starts_on: string;
    ends_on: string;
    status: "DRAFT" | "ACTIVE" | "CLOSED" | "ARCHIVED";
    created_at: string;
    updated_at: string;
    created_by: string | null;
    updated_by: string | null;
  }> = [];
  let intakes: Array<{
    id: string;
    institution_id: string;
    admission_cycle_id: string;
    code: string;
    name: string;
    starts_on: string;
    ends_on: string;
    status: "DRAFT" | "ACTIVE" | "CLOSED" | "ARCHIVED";
    created_at: string;
    updated_at: string;
    created_by: string | null;
    updated_by: string | null;
  }> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let offeringUniversities: Awaited<ReturnType<typeof listActiveOfferingUniversityOptions>> = [];
  let awardingUniversities: Array<{ id: string; name: string; code: string }> = [];
  let campusLabel = "";
  let timeZone: string | null = null;
  let drillJourney: ApplicationsOperationsAnalyticsViewModel | null = null;

  const scope = {
    cycleId: query.cycleId || undefined,
    programmeId: query.programmeId || undefined,
    offeringId: query.offeringId || undefined,
    intakeId: query.intakeId || undefined,
    awardingUniversityId: query.awardingUniversityId || undefined,
  };

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const institutionId = ctx.session.user.institution_id;
      const commandFilters = parseCommandCenterFilters(params);
      const suppressions = commandCenterListSuppressions(commandFilters);
      const needsDrill = !isCommandCenterFilterEmpty(commandFilters);

      // Resolve drill once when advanced Command Center filters are present.
      const drill = needsDrill ? await commandCenterDrillDownForParams(params) : null;
      if (drill) drillJourney = drill.journey;

      // Critical path: paginated list (+ academic filter options only when the URL
      // already scopes by cycle/intake/programme). Offerings/university/campus chrome
      // and unused academic option lists hydrate after paint via filter chrome action.
      const needsCreateChrome = initialMode === "new" || Boolean(applicantSearch);
      const needsAcademicChrome = Boolean(
        query.cycleId || query.intakeId || query.programmeId,
      );
      const emptyCycles = Promise.resolve({ data: [] as typeof cycles, error: null });
      const emptyIntakes = Promise.resolve({ data: [] as typeof intakes, error: null });
      const emptyProgrammes = Promise.resolve({
        data: [] as typeof programmes,
        error: null,
      });
      const [
        apps,
        cycleRows,
        intakeRows,
        programmeRows,
        applicantRows,
        offerings,
        offeringUnivRows,
        awardingUnivRows,
        campus,
        tz,
      ] = await Promise.all([
        listApplications(
          query,
          drill
            ? {
                applicationIds: drill.applicationIds,
                suppressProgramme: suppressions.applicationProgramme,
                suppressCycle: suppressions.applicationCycle,
                suppressStatus: suppressions.applicationStatus,
              }
            : null,
        ),
        needsAcademicChrome
          ? supabase
              .from("admission_cycles")
              .select(
                "id, institution_id, code, name, academic_year_label, starts_on, ends_on, status, created_at, updated_at, created_by, updated_by",
              )
              .eq("institution_id", institutionId)
              .neq("status", "ARCHIVED")
              .order("starts_on", { ascending: false })
          : emptyCycles,
        needsAcademicChrome
          ? supabase
              .from("admission_intakes")
              .select(
                "id, institution_id, admission_cycle_id, code, name, starts_on, ends_on, status, created_at, updated_at, created_by, updated_by",
              )
              .eq("institution_id", institutionId)
              .neq("status", "ARCHIVED")
              .order("starts_on", { ascending: false })
          : emptyIntakes,
        needsAcademicChrome
          ? supabase
              .from("programmes")
              .select("id, code, name")
              .eq("institution_id", institutionId)
              .eq("status", "ACTIVE")
              .order("code")
          : emptyProgrammes,
        applicantSearch
          ? searchApplicants({ search: applicantSearch, status: "ACTIVE", page: 1, pageSize: 10 })
          : Promise.resolve({ rows: [], total: 0, page: 1, pageSize: 10 }),
        needsCreateChrome
          ? listOpenOfferingsForApplications()
          : Promise.resolve([] as Awaited<ReturnType<typeof listOpenOfferingsForApplications>>),
        needsCreateChrome
          ? listActiveOfferingUniversityOptions()
          : Promise.resolve([] as Awaited<ReturnType<typeof listActiveOfferingUniversityOptions>>),
        needsCreateChrome
          ? listAwardingUniversities({ status: "ACTIVE" }).catch(() => [])
          : Promise.resolve([] as Awaited<ReturnType<typeof listAwardingUniversities>>),
        needsCreateChrome
          ? getOperationalCampus().catch(() => null)
          : Promise.resolve(null),
        needsCreateChrome
          ? getInstitutionTimezone(ctx.session.user.institution_id).catch(() => null)
          : Promise.resolve(null),
      ]);

      applications = apps;
      openOfferings = offerings;
      cycles = (cycleRows.data ?? []) as typeof cycles;
      intakes = (intakeRows.data ?? []) as typeof intakes;
      programmes = (programmeRows.data ?? []) as typeof programmes;
      searchedApplicants = applicantRows.rows;
      offeringUniversities = offeringUnivRows;
      awardingUniversities = awardingUnivRows.map((row) => ({
        id: row.id,
        name: row.name,
        code: row.code,
      }));
      campusLabel = campus?.name ?? "";
      timeZone = tz;
      if (needsAcademicChrome && (cycleRows.error || intakeRows.error || programmeRows.error)) {
        loadError = "Some filter options could not be loaded.";
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Applications could not be loaded.";
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  const selectedCycle = cycles.find((cycle) => cycle.id === query.cycleId);
  const selectedProgramme = programmes.find((programme) => programme.id === query.programmeId);
  const selectedOffering = openOfferings.find((offering) => offering.id === query.offeringId);
  const selectedIntake = intakes.find((intake) => intake.id === query.intakeId);
  const scopeLabel = applicationsScopeLabel({
    cycleName: selectedCycle ? `${selectedCycle.code} — ${selectedCycle.name}` : null,
    programmeName: selectedProgramme
      ? `${selectedProgramme.code} — ${selectedProgramme.name}`
      : null,
    offeringName: selectedOffering?.label ?? null,
    intakeName: selectedIntake ? `${selectedIntake.code} — ${selectedIntake.name}` : null,
  });

  return (
    <>
      <ShellPageChrome pageTitle="Applications" />

      <AdmissionsApplicationsWorkspace
        applications={applications.rows}
        total={applications.total}
        page={applications.page}
        pageSize={applications.pageSize}
        filters={{
          search: query.search,
          status: query.status,
          cycleId: query.cycleId,
          intakeId: query.intakeId,
          programmeId: query.programmeId,
          offeringId: query.offeringId,
          awardingUniversityId: query.awardingUniversityId,
          businessRound: query.businessRound,
          reachedRound: query.reachedRound,
          roundStatus: query.roundStatus,
          applicantSearch,
        }}
        cycles={cycles}
        intakes={intakes}
        programmes={programmes}
        openOfferings={openOfferings}
        offeringUniversities={offeringUniversities}
        awardingUniversities={awardingUniversities}
        searchedApplicants={searchedApplicants}
        institutionId={ctx.session.user.institution_id}
        campusLabel={campusLabel}
        canManageApplications={ctx.canManageApplications}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
        scopeLabel={scopeLabel}
        analytics={drillJourney}
        analyticsScope={scope}
        deferAnalytics={!drillJourney}
        deferFilterChrome={initialMode !== "new" && !applicantSearch}
        initialMode={initialMode}
        timeZone={timeZone}
      />
    </>
  );
}
