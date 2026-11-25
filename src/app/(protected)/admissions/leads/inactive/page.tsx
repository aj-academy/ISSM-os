import { redirect } from "next/navigation";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { LeadInactivityWorkspace } from "@/components/admissions/lead-inactivity-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import {
  LEAD_INACTIVITY_DAY_OPTIONS,
  listInactiveAssignedLeads,
} from "@/server/services/admissions/lead-inactivity";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseDays(raw: string | undefined) {
  const value = Number(raw);
  if ((LEAD_INACTIVITY_DAY_OPTIONS as readonly number[]).includes(value)) return value;
  return 10;
}

export default async function AdmissionsInactiveLeadsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  if (!ctx.canManageLeadOps) {
    redirect("/admissions/leads");
  }

  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const days = parseDays(first(params.days));
  const counsellorUserId = (first(params.counsellorUserId) ?? "").trim() || null;
  const page = Math.max(1, Number(first(params.page)) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(first(params.pageSize)) || 25));

  let loadError: string | undefined;
  let data: Awaited<ReturnType<typeof listInactiveAssignedLeads>> = {
    rows: [],
    total: 0,
    page,
    pageSize,
    days,
    byCounsellor: [],
  };
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];
  let timeZone: string | null = null;

  if (configured) {
    try {
      timeZone = await getInstitutionTimezone(ctx.session.user.institution_id);
    } catch {
      timeZone = null;
    }
  }

  if (configured) {
    try {
      const [inactive, staff] = await Promise.all([
        listInactiveAssignedLeads({ days, counsellorUserId, page, pageSize }),
        listAssignableLeadStaff(),
      ]);
      data = inactive;
      staffOptions = staff;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Inactive leads could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Inactive Assigned Leads" />
      <LeadInactivityWorkspace
        rows={data.rows}
        total={data.total}
        page={data.page}
        pageSize={data.pageSize}
        days={data.days}
        byCounsellor={data.byCounsellor}
        counsellorUserId={counsellorUserId}
        staffOptions={staffOptions}
        institutionId={ctx.session.user.institution_id}
        canAssignLeads={ctx.canAssignLeads}
        configured={configured}
        loadError={loadError}
        timeZone={timeZone}
        dayOptions={[...LEAD_INACTIVITY_DAY_OPTIONS]}
      />
    </>
  );
}
