import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { notFound } from "next/navigation";
import { AdmissionsLeadDetail } from "@/components/admissions/lead-detail";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import { isAppError } from "@/lib/errors/app-error";
import {
  ADMISSIONS_STAFF_ROLE_LABELS,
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
  listLeadPrimarySourceChanges,
  listLeadSourceAttributions,
  listLeadSources,
} from "@/server/services/admissions/lead-sources";
import { getWhatsAppComposerCapability } from "@/server/services/admissions/communications/channels";

export const dynamic = "force-dynamic";

async function AdmissionsLeadDetailStream({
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
  let primarySourceChanges: Awaited<ReturnType<typeof listLeadPrimarySourceChanges>> = [];
  let activeSources: Awaited<ReturnType<typeof listLeadSources>> = [];
  let timeZone: string | null = null;
  let whatsAppProviderConfigured = false;

  try {
    const canAssign = ctx.canAssignLeads || ctx.canManageLeadOps;
    const canConvert = ctx.canManageApplications;

    const leadPromise = getLead(leadId);
    const duplicatesPromise = canConvert
      ? leadPromise.then((resolvedLead) =>
          ["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(resolvedLead.status)
            ? { applicants: [] as Awaited<ReturnType<typeof searchLeadDuplicates>>["applicants"] }
            : searchLeadDuplicates({
                mobile: resolvedLead.mobile,
                email: resolvedLead.email,
              }),
        )
      : Promise.resolve({
          applicants: [] as Awaited<ReturnType<typeof searchLeadDuplicates>>["applicants"],
        });
    const commHistoryPromise = ctx.studentCommunication.canViewStudentCommunicationHistory
      ? import("@/server/services/admissions/communications/student-record-email")
          .then(({ listStudentRecordCommunicationHistory }) =>
            listStudentRecordCommunicationHistory({ leadId, limit: 20 }),
          )
          .catch(() => [] as AdmissionCommunicationJob[])
      : Promise.resolve([] as AdmissionCommunicationJob[]);
    const whatsappTemplatesPromise = ctx.canManageLeadOps
      ? import("@/server/services/admissions/communications/templates")
          .then(({ listCommunicationTemplates }) =>
            listCommunicationTemplates({ channel: "WHATSAPP", activeOnly: true }),
          )
          .then((templates) => templates.filter((t) => Boolean(t.whatsapp_template_name)))
          .catch(() => [] as typeof whatsappTemplates)
      : Promise.resolve([] as typeof whatsappTemplates);
    const whatsappConsentPromise = ctx.canManageLeadOps
      ? import("@/server/services/admissions/communications/whatsapp-consent")
          .then(({ getWhatsAppConsentForLead }) => getWhatsAppConsentForLead(leadId))
          .then((consent) => consent?.status ?? null)
          .catch(() => null)
      : Promise.resolve(null);
    const whatsappInboxPromise = ctx.canManageLeadOps
      ? import("@/server/services/admissions/communications/whatsapp-inbox")
          .then(({ getWhatsAppLeadInboxSummary }) => getWhatsAppLeadInboxSummary(leadId))
          .catch(() => null)
      : Promise.resolve(null);

    const [
      resolvedLead,
      snapshot,
      staff,
      offerings,
      offeringUnivRows,
      duplicates,
      receiptRows,
      attributionRows,
      catalogueSources,
      primaryChangeRows,
      zone,
      whatsAppCapability,
      commHistoryRows,
      waTemplates,
      waConsent,
      waInbox,
    ] = await Promise.all([
      leadPromise,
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
      duplicatesPromise,
      ctx.canManageLeadOps ? listIntakeReceiptsForLead(leadId) : Promise.resolve([]),
      listLeadSourceAttributions(leadId).catch(() => []),
      ctx.canManageLeadSources
        ? listLeadSources({ activeOnly: false }).catch(() => [])
        : Promise.resolve([]),
      listLeadPrimarySourceChanges(leadId).catch(() => []),
      getInstitutionTimezone(ctx.session.user.institution_id).catch(() => null),
      getWhatsAppComposerCapability().catch(() => ({
        channelEnabled: false,
        secretsConfigured: false,
        providerConfigured: false,
      })),
      commHistoryPromise,
      whatsappTemplatesPromise,
      whatsappConsentPromise,
      whatsappInboxPromise,
    ]);

    lead = resolvedLead;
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

    matchingApplicants = duplicates.applicants;
    staffOptions = staff;
    openOfferings = offerings;
    offeringUniversities = offeringUnivRows;
    intakeReceipts = receiptRows;
    sourceAttributions = attributionRows;
    primarySourceChanges = primaryChangeRows;
    activeSources = catalogueSources;
    timeZone = zone;
    whatsAppProviderConfigured = whatsAppCapability.providerConfigured;
    communicationJobs = commHistoryRows;
    whatsappTemplates = waTemplates;
    whatsappConsentStatus = waConsent;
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

  return (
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
      primarySourceChanges={primarySourceChanges.map((row) => ({
        id: row.id,
        fromLabel: row.old_source_name,
        toLabel: row.new_source_name,
        reason: row.reason,
        changedBy: row.changed_by_name,
        changedAt: row.changed_at,
      }))}
      activeSources={activeSources}
      communicationJobs={communicationJobs}
      whatsappTemplates={whatsappTemplates}
      whatsappConsentStatus={whatsappConsentStatus}
      whatsappInboxSummary={whatsappInboxSummary}
      roleLabel={roleLabel}
      timeZone={timeZone}
      whatsAppProviderConfigured={whatsAppProviderConfigured}
    />
  );
}

export default async function AdmissionsLeadDetailPage({
  params,
}: {
  params: Promise<{ leadId: string }>;
}) {
  return (
    <>
      <ShellPageChrome
        pageTitle="Lead"
        breadcrumbs={[{ label: "Leads", href: "/admissions/leads" }, { label: "Detail" }]}
      />
      <Suspense fallback={<AdmissionsRoutePending label="Opening lead…" />}>
        <AdmissionsLeadDetailStream params={params} />
      </Suspense>
    </>
  );
}
