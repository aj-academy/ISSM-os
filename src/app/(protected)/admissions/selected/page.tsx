import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsSelectedStudentsWorkspace } from "@/components/admissions/selected-students-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionSelectedStudentsListQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAwardingUniversities } from "@/server/services/admissions/awarding-universities";
import { listSelectedStudents } from "@/server/services/admissions/selection";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsSelectedStudentsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionSelectedStudentsListQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    scope: first(params.scope),
    offerBucket: first(params.offerBucket),
    awardingUniversityId: first(params.awardingUniversityId),
    programmeId: first(params.programmeId),
    counsellorId: first(params.counsellorId),
    intakeId: first(params.intakeId),
    selectedFrom: first(params.selectedFrom),
    selectedTo: first(params.selectedTo),
  });

  // Counsellor filter is manager/ops scoped — non-ops cannot filter other owners.
  const counsellorId = ctx.canManageLeadOps ? query.counsellorId : "";

  let loadError: string | undefined;
  let list: Awaited<ReturnType<typeof listSelectedStudents>> = {
    rows: [],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
    counts: {
      ACTIVE: 0,
      HISTORY: 0,
      AWAITING_OFFER: 0,
      OFFER_OPEN: 0,
      OFFER_ACCEPTED: 0,
    },
  };
  let universities: Array<{ id: string; code: string; name: string }> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let intakes: Array<{ id: string; code: string; name: string }> = [];
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const [rows, universityRows, programmeRows, intakeRows, staff] = await Promise.all([
        listSelectedStudents({ ...query, counsellorId }),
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
        : "Selected students workspace could not be loaded.";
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
        pageTitle="Selected Students"
      />

      <AdmissionsSelectedStudentsWorkspace
        items={list.rows}
        total={list.total}
        counts={list.counts}
        filters={{
          scope: query.scope,
          offerBucket: query.offerBucket,
          search: query.search,
          awardingUniversityId: query.awardingUniversityId,
          programmeId: query.programmeId,
          counsellorId,
          intakeId: query.intakeId,
          selectedFrom: query.selectedFrom,
          selectedTo: query.selectedTo,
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
