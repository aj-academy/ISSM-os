import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsCounsellingWorkspace } from "@/components/admissions/counselling-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionCounsellorDiscussionListQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAwardingUniversities } from "@/server/services/admissions/awarding-universities";
import { listCounsellorDiscussions } from "@/server/services/admissions/counsellor-discussions";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsCounsellingPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionCounsellorDiscussionListQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    status: first(params.status),
    awardingUniversityId: first(params.awardingUniversityId),
    programmeId: first(params.programmeId),
    counsellorId: first(params.counsellorId),
    intakeId: first(params.intakeId),
    scheduledFrom: first(params.scheduledFrom),
    scheduledTo: first(params.scheduledTo),
    completedFrom: first(params.completedFrom),
    completedTo: first(params.completedTo),
  });

  // Counsellor filter is manager/ops scoped — non-ops cannot filter other owners.
  const counsellorId = ctx.canManageLeadOps ? query.counsellorId : "";

  let loadError: string | undefined;
  let list: Awaited<ReturnType<typeof listCounsellorDiscussions>> = {
    rows: [],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
    counts: { AWAITING: 0, SCHEDULED: 0, COMPLETED: 0, CANCELLED: 0 },
  };
  let universities: Array<{ id: string; code: string; name: string }> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let intakes: Array<{ id: string; code: string; name: string }> = [];
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const [rows, universityRows, programmeRows, intakeRows, staff] = await Promise.all([
        listCounsellorDiscussions({ ...query, counsellorId }),
        listAwardingUniversities({ status: "ACTIVE" }).catch(() => []),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .eq("status", "ACTIVE")
          .order("code"),
        supabase
          .from("admission_intakes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .order("starts_on", { ascending: false })
          .limit(100),
        ctx.canManageLeadOps ? listAssignableLeadStaff() : Promise.resolve([]),
      ]);
      list = rows;
      universities = (universityRows ?? []).map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
      }));
      programmes = (programmeRows.data ?? []) as typeof programmes;
      intakes = (intakeRows.data ?? []) as typeof intakes;
      staffOptions = staff;
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Counselling workspace could not be loaded.";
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
        pageTitle="Counselling"
      />

      <AdmissionsCounsellingWorkspace
        items={list.rows}
        total={list.total}
        counts={list.counts}
        filters={{
          status: query.status,
          search: query.search,
          awardingUniversityId: query.awardingUniversityId,
          programmeId: query.programmeId,
          counsellorId,
          intakeId: query.intakeId,
          scheduledFrom: query.scheduledFrom,
          scheduledTo: query.scheduledTo,
          completedFrom: query.completedFrom,
          completedTo: query.completedTo,
          page: list.page,
          pageSize: list.pageSize,
        }}
        universities={universities}
        programmes={programmes}
        intakes={intakes}
        staffOptions={staffOptions}
        canFilterByCounsellor={ctx.canManageLeadOps}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </>
  );
}
