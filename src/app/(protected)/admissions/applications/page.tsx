import { Suspense } from "react";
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
import {
  getInstitutionAdmissionCycles,
  getInstitutionAdmissionIntakes,
  getInstitutionProgrammes,
} from "@/server/services/admissions/reference-data";
import { applicationsScopeLabel } from "@/server/services/admissions/business-journey-analytics";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import type { ApplicationsOperationsAnalyticsViewModel } from "@/components/admissions/applications-ops-analytics-view";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function ApplicationsWorkspaceSkeleton() {
  return (
    <div
      className="max-w-full min-w-0 space-y-3 overflow-x-hidden"
      aria-busy="true"
      aria-label="Loading Applications"
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="h-6 w-36 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
          <div className="mt-1 h-3.5 w-48 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
        </div>
        <div className="h-4 w-20 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
      </div>

      <div className="space-y-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-2.5 shadow-[var(--issm-shadow-soft)]">
        <div className="h-9 w-full animate-pulse rounded bg-[var(--issm-surface-muted)]" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="h-9 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
          <div className="h-9 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
          <div className="h-9 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
        </div>
      </div>

      <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4 shadow-[var(--issm-shadow-soft)]">
        <div className="flex items-center justify-between pb-3">
          <div className="h-5 w-28 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
          <div className="h-4 w-20 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
        </div>
        <div className="space-y-2.5 pt-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center justify-between rounded-md border border-[var(--issm-line)]/50 p-3"
            >
              <div className="space-y-1.5">
                <div className="h-4 w-40 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
                <div className="h-3 w-56 animate-pulse rounded bg-[var(--issm-surface-muted)]" />
              </div>
              <div className="h-6 w-20 animate-pulse rounded-full bg-[var(--issm-surface-muted)]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

async function ApplicationsWorkspaceLoader({
  searchParams,
  ctx,
}: {
  searchParams: SearchParams;
  ctx: Awaited<ReturnType<typeof guardAdmissionsStaffRoute>>;
}) {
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
  let cycles: Awaited<ReturnType<typeof getInstitutionAdmissionCycles>> = [];
  let intakes: Awaited<ReturnType<typeof getInstitutionAdmissionIntakes>> = [];
  let programmes: Awaited<ReturnType<typeof getInstitutionProgrammes>> = [];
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
          ? getInstitutionAdmissionCycles(institutionId).catch(() => [])
          : Promise.resolve([]),
        needsAcademicChrome
          ? getInstitutionAdmissionIntakes(institutionId).catch(() => [])
          : Promise.resolve([]),
        needsAcademicChrome
          ? getInstitutionProgrammes(institutionId).catch(() => [])
          : Promise.resolve([]),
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
      cycles = cycleRows;
      intakes = intakeRows;
      programmes = programmeRows;
      searchedApplicants = applicantRows.rows;
      offeringUniversities = offeringUnivRows;
      awardingUniversities = awardingUnivRows.map((row) => ({
        id: row.id,
        name: row.name,
        code: row.code,
      }));
      campusLabel = campus?.name ?? "";
      timeZone = tz;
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
  );
}

export default async function AdmissionsApplicationsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();

  return (
    <>
      <ShellPageChrome pageTitle="Applications" />

      <Suspense fallback={<ApplicationsWorkspaceSkeleton />}>
        <ApplicationsWorkspaceLoader searchParams={searchParams} ctx={ctx} />
      </Suspense>
    </>
  );
}
