import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { notFound } from "next/navigation";
import { AdmissionsLeadDetail } from "@/components/admissions/lead-detail";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import { isAppError } from "@/lib/errors/app-error";
import {
  ADMISSIONS_STAFF_ROLE_LABELS,
  admissionLeadDisplayName,
  type AdmissionCommunicationJob,
} from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { listOpenOfferingsForApplications } from "@/server/services/admissions/applications";
import { listActiveOfferingUniversityOptions } from "@/server/services/admissions/awarding-universities";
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
  getLeadCrmSnapshot,
  listCrmEvents,
  listIntakeReceiptsForLead,
} from "@/server/services/admissions/crm-events";
import {
  listLeadSourceAttributions,
  listLeadSources,
} from "@/server/services/admissions/lead-sources";
import { getWhatsAppComposerCapability } from "@/server/services/admissions/communications/channels";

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
  let offeringUniversities: Awaited<ReturnType<typeof listActiveOfferingUniversityOptions>> = [];
  let matchingApplicants: Awaited<ReturnType<typeof searchLeadDuplicates>>["applicants"] = [];
  let assignmentEvents: Awaited<ReturnType<typeof listAssignmentEvents>> = [];
  let calls: Awaited<ReturnType<typeof listCallsForLead>> = [];
  let tasks: Awaited<ReturnType<typeof listTasksForLead>> = [];
  let crmEvents: Awaited<ReturnType<typeof listCrmEvents>> = [];
  let intakeReceipts: Awaited<ReturnType<typeof listIntakeReceiptsForLead>> = [];
  let communicationJobs: AdmissionCommunicationJob[] = [];
  let whatsappTemplates: Awaited<
    ReturnType<
      typeof import("@/server/services/admissions/communications/templates").listCommunicationTemplates
    >
  > = [];
  let whatsappConsentStatus: import("@/lib/admissions/communications/whatsapp-security").WhatsAppConsentStatus | null =
    null;
  let whatsappInboxSummary: Awaited<
    ReturnType<
      typeof import("@/server/services/admissions/communications/whatsapp-inbox").getWhatsAppLeadInboxSummary
    >
  > = null;
  let sourceAttributions: Awaited<ReturnType<typeof listLeadSourceAttributions>> = [];
  let activeSources: Awaited<ReturnType<typeof listLeadSources>> = [];
  let timeZone: string | null = null;
  let whatsAppProviderConfigured = false;

  try {
    const canAssign = ctx.canAssignLeads || ctx.canManageLeadOps;
    const canConvert = ctx.canManageApplications;

    const [
      loadedLead,
      snapshot,
      staff,
      offerings,
      offeringUnivRows,
      receiptRows,
      attributionRows,
      catalogueSources,
      zone,
      whatsAppCapability,
      commHistoryRows,
      waTemplateAndConsent,
      waInbox,
    ] = await Promise.all([
      getLead(leadId),
      getLeadCrmSnapshot(leadId, { eventLimit: 100 }),
      canAssign
        ? listAssignableLeadStaff({ includeWorkloadCounts: false })
        : Promise.resolve([] as Awaited<ReturnType<typeof listAssignableLeadStaff>>),
      canConvert
        ? listOpenOfferingsForApplications()
        : Promise.resolve([] as Awaited<ReturnType<typeof listOpenOfferingsForApplications>>),
      canConvert
        ? listActiveOfferingUniversityOptions()
        : Promise.resolve([] as Awaited<ReturnType<typeof listActiveOfferingUniversityOptions>>),
      ctx.canManageLeadOps ? listIntakeReceiptsForLead(leadId) : Promise.resolve([]),
      listLeadSourceAttributions(leadId).catch(() => []),
      ctx.canManageLeadSources ? listLeadSources({ activeOnly: false }).catch(() => []) : Promise.resolve([]),
      getInstitutionTimezone(ctx.session.user.institution_id).catch(() => null),
      getWhatsAppComposerCapability().catch(() => ({
        channelEnabled: false,
        secretsConfigured: false,
        providerConfigured: false,
      })),
      ctx.studentCommunication.canViewStudentCommunicationHistory
        ? import("@/server/services/admissions/communications/student-record-email")
            .then(({ listStudentRecordCommunicationHistory }) =>
              listStudentRecordCommunicationHistory({ leadId, limit: 20 }),
            )
            .catch(() => [] as AdmissionCommunicationJob[])
        : Promise.resolve([] as AdmissionCommunicationJob[]),
      ctx.canManageLeadOps
        ? Promise.all([
            import("@/server/services/admissions/communications/templates").then(
              ({ listCommunicationTemplates }) =>
                listCommunicationTemplates({ channel: "WHATSAPP", activeOnly: true }),
            ),
            import("@/server/services/admissions/communications/whatsapp-consent").then(
              ({ getWhatsAppConsentForLead }) => getWhatsAppConsentForLead(leadId),
            ),
          ]).catch(() => [
            [] as typeof whatsappTemplates,
            null as { status?: typeof whatsappConsentStatus } | null,
          ] as const)
        : Promise.resolve([[] as typeof whatsappTemplates, null] as const),
      ctx.canManageLeadOps
        ? import("@/server/services/admissions/communications/whatsapp-inbox")
            .then(({ getWhatsAppLeadInboxSummary }) => getWhatsAppLeadInboxSummary(leadId))
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    lead = loadedLead;
    if (snapshot) {
      followups = snapshot.followups.map((row) => ({
        ...row,
        created_by_name: row.created_by_name ?? null,
      }));
      calls = snapshot.calls.map((row) => ({
        ...row,
        staff_name: row.staff_name ?? null,
      }));
      tasks = snapshot.tasks;
      crmEvents = snapshot.crmEvents;
      assignmentEvents = snapshot.assignmentEvents;
    } else {
      const [followupRows, events, callRows, taskRows, crmEventRows] = await Promise.all([
        listLeadFollowups(leadId),
        listAssignmentEvents(leadId),
        listCallsForLead({ leadId }),
        listTasksForLead(leadId),
        listCrmEvents(leadId),
      ]);
      followups = followupRows;
      assignmentEvents = events;
      calls = callRows;
      tasks = taskRows;
      crmEvents = crmEventRows;
    }

    const isTerminalLead = ["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status);
    matchingApplicants =
      canConvert && !isTerminalLead
        ? (await searchLeadDuplicates({ mobile: lead.mobile, email: lead.email })).applicants
        : [];

    staffOptions = staff;
    openOfferings = offerings;
    offeringUniversities = offeringUnivRows;
    intakeReceipts = receiptRows;
    sourceAttributions = attributionRows;
    activeSources = catalogueSources;
    timeZone = zone;
    whatsAppProviderConfigured = whatsAppCapability.providerConfigured;
    communicationJobs = commHistoryRows;
    whatsappTemplates = waTemplateAndConsent[0].filter((t) => Boolean(t.whatsapp_template_name));
    whatsappConsentStatus = waTemplateAndConsent[1]?.status ?? null;
    whatsappInboxSummary = waInbox;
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
    <>
      <ShellPageChrome
        pageTitle={leadName || lead.lead_number}
        breadcrumbs={[
          { label: "Leads", href: "/admissions/leads" },
          { label: lead.lead_number },
        ]}
      />


      <AdmissionsLeadDetail
        lead={lead}
        followups={followups}
        calls={calls}
        tasks={tasks}
        matchingApplicants={matchingApplicants}
        staffOptions={staffOptions}
        openOfferings={openOfferings.map((o) => ({ id: o.id, label: o.label }))}
        offeringUniversities={offeringUniversities}
        institutionId={ctx.session.user.institution_id}
        canManageLeads={ctx.canManageLeads}
        canManageApplications={ctx.canManageApplications}
        canManageLeadOps={ctx.canManageLeadOps}
        canAssignLeads={ctx.canAssignLeads}
        canSendStudentRecordEmail={ctx.studentCommunication.canSendStudentRecordEmail}
        canScheduleStudentRecordEmail={ctx.studentCommunication.canScheduleStudentRecordEmail}
        canWriteCustomEmailContent={ctx.studentCommunication.canWriteCustomEmailContent}
        institutionSenderLabel={(() => {
          const emailFrom = getServerEnv().EMAIL_FROM?.trim() ?? "";
          return emailFrom.includes("@") ? emailFrom : "Institution admissions sender";
        })()}
        canViewCommunicationHistory={ctx.studentCommunication.canViewStudentCommunicationHistory}
        canManageLeadSources={ctx.canManageLeadSources}
        assignmentEvents={assignmentEvents}
        crmEvents={crmEvents}
        intakeReceipts={intakeReceipts}
        sourceAttributions={sourceAttributions}
        activeSources={activeSources}
        communicationJobs={communicationJobs}
        whatsappTemplates={whatsappTemplates}
        whatsappConsentStatus={whatsappConsentStatus}
        whatsappInboxSummary={whatsappInboxSummary}
        roleLabel={roleLabel}
        timeZone={timeZone}
        whatsAppProviderConfigured={whatsAppProviderConfigured}
      />
    
    </>
  );
}
