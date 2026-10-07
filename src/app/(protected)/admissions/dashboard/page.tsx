import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsCommandCenter } from "@/components/admissions/command-center";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getAdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";
import { getAdmissionsDashboardContext } from "@/server/services/admissions/memberships";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function uuidOrEmpty(value: string | undefined) {
  if (!value) return "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  )
    ? value
    : "";
}

export default async function AdmissionsDashboardPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const fallback = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const cycleId = uuidOrEmpty(first(params.cycleId));
  const programmeId = uuidOrEmpty(first(params.programmeId));
  const offeringId = uuidOrEmpty(first(params.offeringId));
  const scope = {
    cycleId: cycleId || undefined,
    programmeId: programmeId || undefined,
    offeringId: offeringId || undefined,
  };

  let cycles: Array<{ id: string; code: string; name: string; academic_year_label: string }> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];

  let context: Awaited<ReturnType<typeof getAdmissionsDashboardContext>> | null = null;
  let metrics: Awaited<ReturnType<typeof getAdmissionsCommandCenterMetrics>> | null = null;
  let contextError: string | undefined;
  let metricsError: string | undefined;

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const institutionId = fallback.session.user.institution_id;
      const [ctxResult, metricsResult, cycleRows, programmeRows] = await Promise.all([
        getAdmissionsDashboardContext()
          .then((value) => ({ ok: true as const, value }))
          .catch((error) => ({
            ok: false as const,
            message: isAppError(error)
              ? error.safeMessage
              : "Admissions dashboard could not be loaded.",
          })),
        getAdmissionsCommandCenterMetrics(scope)
          .then((value) => ({ ok: true as const, value }))
          .catch((error) => ({
            ok: false as const,
            message: isAppError(error)
              ? error.safeMessage
              : "Command Center metrics could not be loaded.",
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
      ]);
      if (ctxResult.ok) context = ctxResult.value;
      else contextError = ctxResult.message;
      if (metricsResult.ok) metrics = metricsResult.value;
      else metricsError = metricsResult.message;
      cycles = (cycleRows.data ?? []) as typeof cycles;
      programmes = (programmeRows.data ?? []) as typeof programmes;
    } catch (error) {
      contextError = isAppError(error)
        ? error.safeMessage
        : "Admissions dashboard could not be loaded.";
    }
  }
  const loadError = contextError ?? metricsError;

  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? (ctx.canManageTeam ? "Admin" : "Admissions");
  const cycleName = cycles.find((c) => c.id === cycleId)?.name;
  const programmeName = programmes.find((p) => p.id === programmeId)?.name;
  const scopeLabel = [
    cycleName ? cycleName : "All cycles",
    programmeName ? programmeName : "All programmes",
  ].join(" · ");

  return (
    <>
      <ShellPageChrome
        pageSubtitle="Admission Command Center"
        institutionLabel={context?.institutionName}
      />

      <AdmissionsCommandCenter
        metrics={metrics}
        roleLabel={roleLabel}
        institutionName={context?.institutionName ?? "Current institution"}
        institutionShortName={context?.institutionShortName}
        canManageTeam={ctx.canManageTeam}
        canManageLeads={ctx.canManageLeads}
        canManageSetup={ctx.canManageSetup}
        configured={configured}
        loadError={loadError}
        scopeOptions={{ cycles, programmes }}
        scope={{ cycleId, programmeId, offeringId }}
        scopeLabel={scopeLabel}
      />
    </>
  );
}
