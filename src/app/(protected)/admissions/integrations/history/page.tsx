import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsIntakeHistoryWorkspace } from "@/components/admissions/intake-history-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import {
  ADMISSION_DATE_RANGE_PRESETS,
  resolveDateRangePreset,
  type AdmissionDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { listIntakeHistory, listIntegrations } from "@/server/services/admissions/integrations";

export const dynamic = "force-dynamic";

export default async function AdmissionsIntakeHistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();

  const datePresetRaw = typeof params.datePreset === "string" ? params.datePreset : "LAST_7_DAYS";
  const datePreset = (ADMISSION_DATE_RANGE_PRESETS as readonly string[]).includes(datePresetRaw)
    ? (datePresetRaw as AdmissionDateRangePreset)
    : "LAST_7_DAYS";
  const from = typeof params.from === "string" ? params.from : "";
  const to = typeof params.to === "string" ? params.to : "";
  let timeZone: string | null = null;
  if (configured) {
    try {
      timeZone = await getInstitutionTimezone(ctx.session.user.institution_id);
    } catch {
      timeZone = null;
    }
  }
  const dateRange = resolveDateRangePreset(datePreset, from || null, to || null);

  const split = (value: string | string[] | undefined) =>
    (typeof value === "string" ? value : "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);

  const filters = {
    providers: split(params.provider),
    results: split(params.status),
    integrationIds: split(params.integrationId),
    datePreset,
    from,
    to,
    needsReview: params.needsReview === "1" || params.needsReview === "true",
    search: typeof params.search === "string" ? params.search.trim().slice(0, 80) : "",
  };

  let loadError: string | undefined;
  let events: Awaited<ReturnType<typeof listIntakeHistory>> = [];
  let integrations: Array<{ id: string; displayName: string; provider: string }> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      const [rows, configuredIntegrations] = await Promise.all([
        listIntakeHistory({
          provider: filters.providers.length ? filters.providers : null,
          status: filters.results.length ? filters.results : null,
          integrationId: filters.integrationIds.length ? filters.integrationIds : null,
          from: dateRange.from,
          to: dateRange.to,
          needsReview: filters.needsReview ? true : null,
          search: filters.search || null,
          limit: 200,
        }),
        listIntegrations(),
      ]);
      events = rows;
      integrations = configuredIntegrations.map((row) => ({
        id: row.id,
        displayName: row.display_name,
        provider: row.provider,
      }));
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Intake history could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can view intake history.";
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
        pageTitle="Intake Monitor"
        pageSubtitle="Data Intake Monitor"
      />


      <div className="space-y-6">
        <AdmissionsPageHeader
          title="Data Intake Monitor"
          description="Unified history of Meta, Google Ads, Sheets, Website API, and manual import intake attempts."
        />
        <AdmissionsIntakeHistoryWorkspace
          events={events}
          filters={filters}
          integrations={integrations}
          configured={configured}
          loadError={loadError}
          roleLabel={roleLabel}
          timeZone={timeZone}
        />
      </div>
    
    </>
  );
}
