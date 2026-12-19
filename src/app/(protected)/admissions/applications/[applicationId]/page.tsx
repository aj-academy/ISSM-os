import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { notFound } from "next/navigation";
import { AdmissionsApplicationDetail } from "@/components/admissions/application-detail";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { isDocumentRecoveryEnabled } from "@/server/services/data-protection/document-recovery-gate";
import {
  getOperationalCampus,
  listOpenOfferingsForApplications,
} from "@/server/services/admissions/applications";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import { listOfferingUniversities } from "@/server/services/admissions/awarding-universities";
import { listIntakeReceiptsForLead } from "@/server/services/admissions/crm-events";
import { getLeadByConvertedApplicationId } from "@/server/services/admissions/leads";
import { buildSourceAttributionView } from "@/lib/admissions/source-attribution";
import { canManageAdmissionStages, canWaiveAdmissionR1 } from "@/lib/admissions/access";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { loadApplicationDetailShellJourney } from "@/server/services/admissions/application-detail-tab";
import { listLeadSources } from "@/server/services/admissions/lead-sources";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";

export const dynamic = "force-dynamic";

async function AdmissionsApplicationDetailStream({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { applicationId } = await params;
  const configured = isPublicSupabaseConfigured();

  if (!configured) {
    notFound();
  }

  let shell: Awaited<ReturnType<typeof loadApplicationDetailShellJourney>>;
  try {
    shell = await loadApplicationDetailShellJourney(applicationId);
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  const loadSourceAttribution = async (): Promise<{
    attribution: ReturnType<typeof buildSourceAttributionView>;
    primarySourceId: string;
  }> => {
    try {
      const linkedLead = await getLeadByConvertedApplicationId(applicationId);
      if (!linkedLead) {
        return { attribution: buildSourceAttributionView({ lead: null }), primarySourceId: "" };
      }
      const intakeReceipts = await listIntakeReceiptsForLead(linkedLead.id);
      return {
        attribution: buildSourceAttributionView({ lead: linkedLead, intakeReceipts }),
        primarySourceId: linkedLead.primary_source_id ?? "",
      };
    } catch {
      return { attribution: buildSourceAttributionView({ lead: null }), primarySourceId: "" };
    }
  };

  const [campus, sourceBundle, openOfferings, institutionTimeZone, mappedUniversities, ownerStaff, leadSources] =
    await Promise.all([
      getOperationalCampus().catch(() => null),
      loadSourceAttribution(),
      listOpenOfferingsForApplications().catch(() => []),
      getInstitutionTimezone(ctx.session.user.institution_id).catch(() => null),
      listOfferingUniversities(shell.application.admission_program_offering_id, {
        status: "ACTIVE",
      }).catch(() => []),
      ctx.canAssignLeads
        ? listAssignableLeadStaff().catch(() => [])
        : Promise.resolve([] as Awaited<ReturnType<typeof listAssignableLeadStaff>>),
      ctx.canManageLeadSources
        ? listLeadSources({ activeOnly: true }).catch(() => [] as AdmissionLeadSourceOption[])
        : Promise.resolve([] as AdmissionLeadSourceOption[]),
    ]);
  const sourceAttribution = sourceBundle.attribution;
  const currentPrimarySourceId = sourceBundle.primarySourceId;

  const offeringUniversities = mappedUniversities.map((row) => ({
    id: row.awarding_university_id,
    name: row.university_name ?? "University",
    code: row.university_code ?? "",
  }));

  const currentOwnerName =
    ownerStaff.find((row) => row.id === (shell.application.assigned_to_user_id ?? ""))?.full_name ??
    null;

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <AdmissionsApplicationDetail
      application={shell.application}
      openOfferings={openOfferings}
      institutionId={ctx.session.user.institution_id}
      campusLabel={campus?.name ?? ""}
      canManageApplications={ctx.canManageApplications}
      canUploadDocuments={ctx.canUploadDocuments}
      canVerifyDocuments={ctx.canVerifyDocuments}
      canRequestDocuments={ctx.canManageLeadOps}
      canReviewEligibility={ctx.canReviewEligibility}
      canScheduleAssessments={ctx.canScheduleAssessments}
      canEvaluateAssessments={ctx.canEvaluateAssessments}
      canScheduleInterviews={ctx.canScheduleInterviews}
      canManageInterviews={ctx.canManageInterviews}
      canManageSelection={ctx.canManageSelection}
      canManageOffers={ctx.canManageOffers}
      canManageConfirmations={ctx.canManageConfirmations}
      documentChecklist={shell.documentChecklist.items}
      documentCompleteness={shell.documentChecklist.completeness}
      r1Decision={shell.r1Decision}
      initialBusinessJourney={shell.businessJourney}
      hasPublishedMetTests={shell.hasPublishedMetTests}
      deferTabPanels
      canWaiveR1={canWaiveAdmissionR1({
        canManageTeam: ctx.canManageTeam,
        admissionsRole: ctx.admissionsRole,
      })}
      canManageStages={canManageAdmissionStages({
        canManageTeam: ctx.canManageTeam,
        admissionsRole: ctx.admissionsRole,
      })}
      sourceAttribution={sourceAttribution}
      canChangePrimarySource={ctx.canManageLeadSources && Boolean(sourceAttribution.leadId)}
      leadSourceOptions={leadSources}
      currentPrimarySourceId={currentPrimarySourceId}
      roleLabel={roleLabel}
      institutionTimeZone={institutionTimeZone}
      offeringUniversities={offeringUniversities}
      canChangeAwardingUniversity={ctx.canManageSetup}
      documentRecoveryEnabled={isDocumentRecoveryEnabled()}
      canAssignOwner={ctx.canAssignLeads}
      ownerStaffOptions={ownerStaff.map((row) => ({
        id: row.id,
        full_name: row.full_name,
        email: row.email,
        role_code: row.role_code,
      }))}
      currentOwnerName={currentOwnerName}
      canRetryCommunications={ctx.canManageLeadOps}
      canSendStudentRecordEmail={ctx.studentCommunication.canSendStudentRecordEmail}
      canScheduleStudentRecordEmail={ctx.studentCommunication.canScheduleStudentRecordEmail}
      canWriteCustomEmailContent={ctx.studentCommunication.canWriteCustomEmailContent}
    />
  );
}

export default async function AdmissionsApplicationDetailPage({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  return (
    <>
      <ShellPageChrome
        pageTitle="Application"
        breadcrumbs={[
          { label: "Applications", href: "/admissions/applications" },
          { label: "Detail" },
        ]}
      />
      <Suspense fallback={<AdmissionsRoutePending label="Opening application…" />}>
        <AdmissionsApplicationDetailStream params={params} />
      </Suspense>
    </>
  );
}
