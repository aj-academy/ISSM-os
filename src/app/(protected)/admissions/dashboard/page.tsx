import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { DashboardMetricsPanel } from "@/app/(protected)/admissions/dashboard/dashboard-metrics";
import {
  commandCenterEnumOptions,
  commandCenterFilterCount,
  parseCommandCenterFilters,
  type CommandCenterFilterOptions,
} from "@/lib/admissions/command-center-filters";
import { ADMISSION_LEAD_SOURCE_LABELS, ADMISSION_LEAD_SOURCES, type AdmissionLeadSource } from "@/types/admissions";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getAdmissionsDashboardContext } from "@/server/services/admissions/memberships";
import { CommandCenterFiltersPanel } from "@/components/admissions/command-center-filters-panel";
import { AdmissionsEmptyState } from "@/components/admissions/ui";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function PrimaryMetricsFallback({
  filters,
  filterOptions,
}: {
  filters: ReturnType<typeof parseCommandCenterFilters>;
  filterOptions: CommandCenterFilterOptions;
}) {
  return (
    <div className="space-y-4">
      <CommandCenterFiltersPanel filters={filters} options={filterOptions} />
      <div
        className="rounded-[10px] border border-dashed border-[var(--issm-line)] px-4 py-10"
        aria-busy="true"
        aria-label="Loading Command Center KPIs"
      >
        <p className="m-0 text-[14px] font-semibold text-[var(--issm-ink)]">Loading pipeline KPIs…</p>
        <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
          Executive counts and today&apos;s priorities appear first; charts follow.
        </p>
      </div>
    </div>
  );
}

export default async function AdmissionsDashboardPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const filters = parseCommandCenterFilters(params);

  let cycles: Array<{ id: string; code: string; name: string; academic_year_label: string }> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];

  let context: Awaited<ReturnType<typeof getAdmissionsDashboardContext>> | null = null;
  let counsellors: CommandCenterFilterOptions["counsellors"] = [];
  let sources: CommandCenterFilterOptions["sources"] = ADMISSION_LEAD_SOURCES.map((source) => ({
    value: source,
    label: ADMISSION_LEAD_SOURCE_LABELS[source],
  }));
  let vendors: CommandCenterFilterOptions["vendors"] = [];
  let contextError: string | undefined;

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const institutionId = fallback.session.user.institution_id;
      // Context + filter option queries only — metrics stream in Suspense below.
      const [ctxResult, cycleRows, programmeRows, staffRows, sourceRows] = await Promise.all([
        getAdmissionsDashboardContext()
          .then((value) => ({ ok: true as const, value }))
          .catch((error) => ({
            ok: false as const,
            message: isAppError(error)
              ? error.safeMessage
              : "Admissions dashboard could not be loaded.",
          })),
        supabase
          .from("admission_cycles")
          .select("id, code, name, academic_year_label")
          .eq("institution_id", institutionId)
          .neq("status", "ARCHIVED")
          .order("starts_on", { ascending: false }),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .order("code"),
        supabase
          .from("admissions_staff_memberships")
          .select("user_id, users!admissions_staff_memberships_user_id_fkey(full_name)")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE"),
        supabase
          .from("admission_lead_sources")
          .select("id, code, name, category")
          .eq("institution_id", institutionId)
          .eq("is_active", true)
          .order("name"),
      ]);
      if (ctxResult.ok) context = ctxResult.value;
      else contextError = ctxResult.message;
      cycles = (cycleRows.data ?? []) as typeof cycles;
      programmes = (programmeRows.data ?? []) as typeof programmes;
      counsellors = ((staffRows.data ?? []) as Array<{
        user_id: string;
        users: { full_name: string } | { full_name: string }[] | null;
      }>).map((row) => {
        const user = Array.isArray(row.users) ? row.users[0] : row.users;
        return { value: row.user_id, label: user?.full_name ?? "Team member" };
      });
      const catalogue = (sourceRows.data ?? []) as Array<{
        id: string;
        code: string;
        name: string;
        category: string;
      }>;
      if (catalogue.length > 0) {
        sources = catalogue.map((source) => ({
          value: source.code,
          label: source.name || ADMISSION_LEAD_SOURCE_LABELS[source.code as AdmissionLeadSource] || source.code,
        }));
        vendors = catalogue
          .filter((source) => source.category === "VENDOR")
          .map((source) => ({ value: source.id, label: source.name }));
      }
    } catch (error) {
      contextError = isAppError(error)
        ? error.safeMessage
        : "Admissions dashboard could not be loaded.";
    }
  }

  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? (ctx.canManageTeam ? "Admin" : "Admissions");
  const appliedCount = commandCenterFilterCount(filters);
  const scopeLabel =
    appliedCount > 0
      ? `${appliedCount} ${appliedCount === 1 ? "filter" : "filters"} applied`
      : undefined;
  const enums = commandCenterEnumOptions();
  const filterOptions: CommandCenterFilterOptions = {
    cycles: cycles.map((cycle) => ({
      value: cycle.id,
      label: cycle.academic_year_label ? `${cycle.name} (${cycle.academic_year_label})` : cycle.name,
    })),
    programmes: programmes.map((programme) => ({
      value: programme.id,
      label: `${programme.code} — ${programme.name}`,
    })),
    counsellors,
    sources,
    vendors,
    ...enums,
  };

  if (!configured) {
    return (
      <>
        <ShellPageChrome pageSubtitle="Admission Command Center" />
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect the development Supabase project before using the Admissions Command Center."
        />
      </>
    );
  }

  if (contextError) {
    return (
      <>
        <ShellPageChrome pageSubtitle="Admission Command Center" />
        <AdmissionsEmptyState title="Unable to load Command Center" description={contextError} />
      </>
    );
  }

  return (
    <>
      <ShellPageChrome
        pageSubtitle="Admission Command Center"
        institutionLabel={context?.institutionName}
      />

      <Suspense fallback={<PrimaryMetricsFallback filters={filters} filterOptions={filterOptions} />}>
        <DashboardMetricsPanel
          filters={filters}
          filterOptions={filterOptions}
          roleLabel={roleLabel}
          institutionName={context?.institutionName ?? "Current institution"}
          institutionShortName={context?.institutionShortName}
          canManageTeam={ctx.canManageTeam}
          canManageLeads={ctx.canManageLeads}
          canManageSetup={ctx.canManageSetup}
          configured={configured}
          scopeLabel={scopeLabel}
        />
      </Suspense>
    </>
  );
}
