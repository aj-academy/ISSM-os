import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsCallsWorkspace } from "@/components/admissions/calls-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionWorkQueueQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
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
  const query = admissionWorkQueueQuerySchema.parse({
    scope: first(params.scope),
    counsellorId: first(params.counsellorId),
    status: first(params.status),
    activityType: "ALL",
    bucket: "TODAY",
  });
  const scope = query.scope === "TEAM" && !ctx.canManageLeadOps ? "MY" : query.scope;

  let loadError: string | undefined;
  let calls: Awaited<ReturnType<typeof listCalls>> = [];
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];

  if (configured) {
    try {
      const [rows, staff] = await Promise.all([
        listCalls({ ...query, scope }),
        ctx.canManageLeadOps ? listAssignableLeadStaff() : Promise.resolve([]),
      ]);
      calls = rows;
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
    <DashboardShell
      title="Calls / Activities"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="calls"
      module="ADMISSIONS"
      pageSubtitle="Logged call outcomes"
    >
      <AdmissionsCallsWorkspace
        calls={calls}
        filters={{
          scope,
          counsellorId: query.counsellorId,
          status: query.status,
        }}
        staffOptions={staffOptions}
        canManageLeadOps={ctx.canManageLeadOps}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </DashboardShell>
  );
}
