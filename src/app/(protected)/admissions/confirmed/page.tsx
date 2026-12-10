import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { ConfirmedAdmissionsWorkspace } from "@/components/admissions/confirmed-admissions-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  isCommandCenterFilterEmpty,
  parseCommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { admissionConfirmationListFilterSchema } from "@/lib/validation/admissions";
import {
  ADMISSIONS_STAFF_ROLE_LABELS,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAdmissionConfirmations } from "@/server/services/admissions/admission-confirmations";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import { listAwardingUniversities } from "@/server/services/admissions/awarding-universities";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsConfirmedPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const commandFilters = parseCommandCenterFilters(params);
  const explicitDateWindow = Boolean(
    first(params.datePreset) || first(params.from) || first(params.to),
  );
  let confirmedWindow: { confirmedFrom?: string; confirmedTo?: string } = {};
  if (configured && explicitDateWindow && commandFilters.datePreset !== "ALL") {
    const timeZone = await getInstitutionTimezone(ctx.session.user.institution_id).catch(() => null);
    const range = resolveInstitutionDateRange({
      preset: commandFilters.datePreset,
      customFrom: commandFilters.from,
      customTo: commandFilters.to,
      timeZone,
    });
    if (range.fromIso && range.toIso) {
      confirmedWindow = { confirmedFrom: range.fromIso, confirmedTo: range.toIso };
    }
  }
  const query = admissionConfirmationListFilterSchema.parse({
    status: first(params.status),
    handoverStatus: first(params.handoverStatus),
    search: first(params.search),
    awardingUniversityId: first(params.awardingUniversityId),
    ...confirmedWindow,
  });

  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof listAdmissionConfirmations>> = [];
  let universities: Array<{ id: string; code: string; name: string }> = [];

  if (configured) {
    let drillError: string | undefined;
    let drill: Awaited<ReturnType<typeof commandCenterDrillDownForParams>> = null;
    if (!isCommandCenterFilterEmpty(commandFilters)) {
      try {
        drill = await commandCenterDrillDownForParams(params);
      } catch (error) {
        drillError = isAppError(error)
          ? error.safeMessage
          : "Confirmed admissions could not be loaded.";
      }
    }
    const [listResult, universityRows] = await Promise.all([
      drillError
        ? Promise.resolve({
            rows: [] as Awaited<ReturnType<typeof listAdmissionConfirmations>>,
            error: drillError,
          })
        : listAdmissionConfirmations(query, drill ? { applicationIds: drill.applicationIds } : null)
        .then((rows) => ({ rows, error: undefined as string | undefined }))
        .catch((error: unknown) => ({
          rows: [] as Awaited<ReturnType<typeof listAdmissionConfirmations>>,
          error: isAppError(error)
            ? error.safeMessage
            : "Confirmed admissions could not be loaded.",
        })),
      listAwardingUniversities({ status: "ACTIVE" }).catch(() => []),
    ]);
    items = listResult.rows;
    loadError = listResult.error;
    universities = (universityRows ?? []).map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
    }));
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <>
      <ShellPageChrome
        pageTitle="Confirmed Admissions"
      />

      <ConfirmedAdmissionsWorkspace
        items={items}
        status={query.status}
        handoverStatus={query.handoverStatus}
        search={query.search}
        awardingUniversityId={query.awardingUniversityId}
        universities={universities}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </>
  );
}
