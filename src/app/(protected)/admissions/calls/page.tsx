import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsCallsWorkspace } from "@/components/admissions/calls-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionCallsListQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import type { AdmissionCallsListResult } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import { listCalls } from "@/server/services/admissions/lead-calls";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Calls / Activities operational surface.
 * Uses existing admission_lead_calls via listCalls — no new backend table.
 */
export default async function AdmissionsCallsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionCallsListQuerySchema.parse({
    scope: first(params.scope),
    counsellorIds: first(params.counsellorIds) ?? first(params.counsellorId),
    counsellorId: first(params.counsellorId),
    outcomes: first(params.outcomes) ?? first(params.status),
    status: first(params.status),
    datePreset: first(params.datePreset),
    dateFrom: first(params.dateFrom),
    dateTo: first(params.dateTo),
    search: first(params.search),
    page: first(params.page),
    pageSize: first(params.pageSize),
  });
  const scope = query.scope === "TEAM" && !ctx.canManageLeadOps ? "MY" : query.scope;

  let loadError: string | undefined;
  let result: AdmissionCallsListResult | null = null;
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];

  if (configured) {
    try {
      const [listResult, staff] = await Promise.all([
        listCalls({ ...query, scope }),
        ctx.canManageLeadOps ? listAssignableLeadStaff() : Promise.resolve([]),
      ]);
      result = listResult;
      staffOptions = staff;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Calls could not be loaded.";
    }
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
        pageTitle="Calls / Activities"
      />

      <AdmissionsCallsWorkspace
        result={result}
        filters={{
          scope,
          counsellorIds: scope === "MY" ? [] : query.counsellorIds,
          outcomes: query.outcomes,
          datePreset: query.datePreset,
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
          search: query.search,
          page: query.page,
          pageSize: query.pageSize,
        }}
        staffOptions={staffOptions}
        canManageLeadOps={ctx.canManageLeadOps}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </>
  );
}
