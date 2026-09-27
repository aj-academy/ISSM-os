import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsLeadsWorkspace } from "@/components/admissions/leads-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { admissionsLeadsListQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listOpenOfferingsForApplications } from "@/server/services/admissions/applications";
import {
  listAssignableLeadStaff,
  listLeads,
  searchLeadDuplicates,
} from "@/server/services/admissions/leads";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsLeadsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionsLeadsListQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    status: first(params.status),
    source: first(params.source),
    assignedToUserId: first(params.assignedToUserId),
    programmeId: first(params.programmeId),
    followUpDue: first(params.followUpDue),
    queue: first(params.queue),
  });
  const draftMobile = (first(params.draftMobile) ?? "").trim();
  const draftEmail = (first(params.draftEmail) ?? "").trim();
  const createMode = first(params.create) === "1";

  let loadError: string | undefined;
  let leads = { rows: [] as Awaited<ReturnType<typeof listLeads>>["rows"], total: 0, page: 1, pageSize: 20 };
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let openOfferings: Awaited<ReturnType<typeof listOpenOfferingsForApplications>> = [];
  let duplicateLeads: Awaited<ReturnType<typeof searchLeadDuplicates>>["leads"] = [];
  let duplicateApplicants: Awaited<ReturnType<typeof searchLeadDuplicates>>["applicants"] = [];

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const [leadRows, staff, offerings, programmeRows, duplicates] = await Promise.all([
        listLeads(query),
        listAssignableLeadStaff(),
        listOpenOfferingsForApplications(),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .eq("status", "ACTIVE")
          .order("code"),
        draftMobile || draftEmail
          ? searchLeadDuplicates({ mobile: draftMobile || undefined, email: draftEmail || null })
          : Promise.resolve({ leads: [], applicants: [] }),
      ]);
      leads = leadRows;
      staffOptions = staff;
      openOfferings = offerings;
      programmes = (programmeRows.data ?? []) as typeof programmes;
      duplicateLeads = duplicates.leads;
      duplicateApplicants = duplicates.applicants;
      if (programmeRows.error) loadError = "Some filter options could not be loaded.";
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Leads could not be loaded.";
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
      title="Lead Management"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent={
        query.queue === "NEEDS_FOLLOW_UP"
          ? "leads-needs-followup"
          : query.queue === "UNASSIGNED"
            ? "leads-unassigned"
            : "leads"
      }
      module="ADMISSIONS"
      pageSubtitle={
        query.queue === "NEEDS_FOLLOW_UP"
          ? "Follow-ups due today"
          : query.queue === "UNASSIGNED"
            ? "Unassigned enquiries"
            : "Enquiry CRM"
      }
    >
      <AdmissionsLeadsWorkspace
        leads={leads.rows}
        total={leads.total}
        page={leads.page}
        pageSize={leads.pageSize}
        filters={{
          search: query.search,
          status: query.status,
          source: query.source,
          assignedToUserId: query.assignedToUserId,
          programmeId: query.programmeId,
          followUpDue: query.followUpDue,
          queue: query.queue,
        }}
        staffOptions={staffOptions}
        programmes={programmes}
        openOfferings={openOfferings.map((o) => ({ id: o.id, label: o.label }))}
        duplicateLeads={duplicateLeads}
        duplicateApplicants={duplicateApplicants}
        institutionId={ctx.session.user.institution_id}
        canManageLeads={ctx.canManageLeads}
        canManageLeadOps={ctx.canManageLeadOps}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
        initialMode={createMode ? "create" : "list"}
      />
    </DashboardShell>
  );
}
