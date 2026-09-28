import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsLeadDetail } from "@/components/admissions/lead-detail";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS, admissionLeadDisplayName } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listOpenOfferingsForApplications } from "@/server/services/admissions/applications";
import { listAssignmentEvents } from "@/server/services/admissions/lead-assignment";
import {
  getLead,
  listAssignableLeadStaff,
  listLeadFollowups,
  searchLeadDuplicates,
} from "@/server/services/admissions/leads";
import { listCallsForLead } from "@/server/services/admissions/lead-calls";
import { listTasksForLead } from "@/server/services/admissions/crm-tasks";
import {
  listCrmEvents,
  listIntakeReceiptsForLead,
} from "@/server/services/admissions/crm-events";
import { listCommunicationJobs } from "@/server/services/admissions/communications/jobs";

export const dynamic = "force-dynamic";

export default async function AdmissionsLeadDetailPage({
  params,
}: {
  params: Promise<{ leadId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { leadId } = await params;
  if (!isPublicSupabaseConfigured()) notFound();

  let lead: Awaited<ReturnType<typeof getLead>> | null = null;
  let followups: Awaited<ReturnType<typeof listLeadFollowups>> = [];
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];
  let openOfferings: Awaited<ReturnType<typeof listOpenOfferingsForApplications>> = [];
  let matchingApplicants: Awaited<ReturnType<typeof searchLeadDuplicates>>["applicants"] = [];
  let assignmentEvents: Awaited<ReturnType<typeof listAssignmentEvents>> = [];
  let calls: Awaited<ReturnType<typeof listCallsForLead>> = [];
  let tasks: Awaited<ReturnType<typeof listTasksForLead>> = [];
  let crmEvents: Awaited<ReturnType<typeof listCrmEvents>> = [];
  let intakeReceipts: Awaited<ReturnType<typeof listIntakeReceiptsForLead>> = [];
  let communicationJobs: Awaited<ReturnType<typeof listCommunicationJobs>> = [];

  try {
    lead = await getLead(leadId);
    const [
      followupRows,
      staff,
      offerings,
      duplicates,
      events,
      callRows,
      taskRows,
      crmEventRows,
      receiptRows,
    ] = await Promise.all([
        listLeadFollowups(leadId),
        listAssignableLeadStaff(),
        listOpenOfferingsForApplications(),
        searchLeadDuplicates({
          mobile: lead.mobile,
          email: lead.email,
        }),
        listAssignmentEvents(leadId),
        listCallsForLead({ leadId }),
        listTasksForLead(leadId),
        listCrmEvents(leadId),
        listIntakeReceiptsForLead(leadId),
      ]);
    followups = followupRows;
    staffOptions = staff;
    openOfferings = offerings;
    matchingApplicants = duplicates.applicants;
    assignmentEvents = events;
    calls = callRows;
    tasks = taskRows;
    crmEvents = crmEventRows;
    intakeReceipts = receiptRows;
    if (ctx.canManageLeadOps) {
      try {
        communicationJobs = await listCommunicationJobs({ leadId, limit: 20 });
      } catch {
        communicationJobs = [];
      }
    }
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  const leadName = admissionLeadDisplayName(lead);

  return (
    <DashboardShell
      title={leadName || lead.lead_number}
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="leads"
      module="ADMISSIONS"
      pageSubtitle={`${lead.lead_number}${lead.programme_name ? ` · ${lead.programme_name}` : ""}`}
      breadcrumbs={[
        { label: "Lead Management", href: "/admissions/leads" },
        { label: lead.lead_number },
      ]}
    >
      <AdmissionsLeadDetail
        lead={lead}
        followups={followups}
        calls={calls}
        tasks={tasks}
        matchingApplicants={matchingApplicants}
        staffOptions={staffOptions}
        openOfferings={openOfferings.map((o) => ({ id: o.id, label: o.label }))}
        institutionId={ctx.session.user.institution_id}
        canManageLeads={ctx.canManageLeads}
        canManageApplications={ctx.canManageApplications}
        canManageLeadOps={ctx.canManageLeadOps}
        assignmentEvents={assignmentEvents}
        crmEvents={crmEvents}
        intakeReceipts={intakeReceipts}
        communicationJobs={communicationJobs}
        roleLabel={roleLabel}
      />
    </DashboardShell>
  );
}
