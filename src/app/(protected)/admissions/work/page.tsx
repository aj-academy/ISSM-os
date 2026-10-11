import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsCrmWorkQueueWorkspace } from "@/components/admissions/crm-work-queue-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionWorkQueueQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import {
  getWorkQueue,
  getWorkQueueCounts,
  listLeadsAwaitingFirstContact,
} from "@/server/services/admissions/work-queue";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsWorkQueuePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionWorkQueueQuerySchema.parse({
    scope: first(params.scope),
    bucket: first(params.bucket),
    counsellorId: first(params.counsellorId),
    programmeId: first(params.programmeId),
    activityType: first(params.activityType),
    status: first(params.status),
    date: first(params.date),
  });
  const followUpType = (first(params.followUpType) ?? "").trim().toUpperCase();
  const scope = query.scope === "TEAM" && !ctx.canManageLeadOps ? "MY" : query.scope;
  const effectiveQuery = { ...query, scope };

  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof getWorkQueue>> = [];
  let counts: Awaited<ReturnType<typeof getWorkQueueCounts>> = {
    TODAY: 0,
    OVERDUE: 0,
    UPCOMING: 0,
    COMPLETED: 0,
  };
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let awaitingFirstContact: Awaited<ReturnType<typeof listLeadsAwaitingFirstContact>> = {
    items: [],
    slaMinutes: null,
  };

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const [rows, bucketCounts, staff, awaiting, programmeRows] = await Promise.all([
        getWorkQueue(effectiveQuery),
        getWorkQueueCounts(scope, {
          counsellorId: query.counsellorId || undefined,
          programmeId: query.programmeId || undefined,
          activityType: query.activityType,
          date: query.date || undefined,
        }),
        ctx.canManageLeadOps ? listAssignableLeadStaff() : Promise.resolve([]),
        listLeadsAwaitingFirstContact(scope),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .eq("status", "ACTIVE")
          .order("code"),
      ]);
      items = rows;
      counts = bucketCounts;
      staffOptions = staff;
      awaitingFirstContact = awaiting;
      programmes = (programmeRows.data ?? []) as typeof programmes;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Work queue could not be loaded.";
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
        pageTitle="Follow-ups / My Work"
        pageSubtitle="Overdue, today, upcoming & completed"
      />

      <AdmissionsCrmWorkQueueWorkspace
        items={items}
        awaitingFirstContact={awaitingFirstContact}
        counts={counts}
        filters={{
          scope,
          bucket: query.bucket,
          counsellorId: query.counsellorId,
          programmeId: query.programmeId,
          activityType: query.activityType,
          date: query.date,
          followUpType: followUpType || undefined,
        }}
        staffOptions={staffOptions}
        programmes={programmes}
        institutionId={ctx.session.user.institution_id}
        canManageLeadOps={ctx.canManageLeadOps}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
      />
    </>
  );
}
