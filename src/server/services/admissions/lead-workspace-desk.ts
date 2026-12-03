import "server-only";

import type { LeadWorkspaceDeskData } from "@/components/admissions/lead-workspace-drawer";
import { deriveApplicationLifecycleStages } from "@/lib/admissions/lifecycle-stages";
import { getApplication } from "@/server/services/admissions/applications";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplicationAssessmentPanel } from "@/server/services/admissions/assessment-attempts";
import { getEligibilityReview } from "@/server/services/admissions/eligibility-reviews";
import { getApplicationInterviewPanel } from "@/server/services/admissions/interviews";
import { getApplicationSelectionPanel } from "@/server/services/admissions/selection";
import { getApplicationOfferPanel } from "@/server/services/admissions/offers";
import { getApplicationConfirmationPanel } from "@/server/services/admissions/admission-confirmations";
import { getApplicationHandoverPanel } from "@/server/services/admissions/student-handover";
import { listCommunicationJobs } from "@/server/services/admissions/communications/jobs";
import { listCallsForLead } from "@/server/services/admissions/lead-calls";
import { getLeadCrmSnapshot, listCrmEvents } from "@/server/services/admissions/crm-events";
import { getLead, listLeadFollowups } from "@/server/services/admissions/leads";
import { listAssignmentEvents } from "@/server/services/admissions/lead-assignment";

/**
 * Lead workspace drawer payload.
 * Default path skips the 9-way application lifecycle fan-out so desk open stays fast;
 * set `includeApplicationLifecycle` for deep-link / Application-tab completeness.
 */
export async function loadLeadWorkspaceDeskData(
  leadId: string,
  options?: {
    canManageLeadOps?: boolean;
    includeApplicationLifecycle?: boolean;
  },
): Promise<LeadWorkspaceDeskData | null> {
  const canManageLeadOps = options?.canManageLeadOps === true;
  const includeApplicationLifecycle = options?.includeApplicationLifecycle === true;

  try {
    const [lead, snapshot, communicationJobs] = await Promise.all([
      getLead(leadId),
      getLeadCrmSnapshot(leadId, { eventLimit: 100 }),
      canManageLeadOps
        ? listCommunicationJobs({ leadId, limit: 20 }).catch(
            () => [] as LeadWorkspaceDeskData["communicationJobs"],
          )
        : Promise.resolve([] as LeadWorkspaceDeskData["communicationJobs"]),
    ]);

    const [followups, calls, crmEvents, assignmentEvents] = snapshot
      ? [snapshot.followups, snapshot.calls, snapshot.crmEvents, snapshot.assignmentEvents]
      : await Promise.all([
          listLeadFollowups(leadId),
          listCallsForLead({ leadId }),
          listCrmEvents(leadId),
          listAssignmentEvents(leadId).catch(() => []),
        ]);

    let applicationStages: LeadWorkspaceDeskData["applicationStages"] = null;
    let applicationNumber: string | null = null;
    let applicationStatus: string | null = null;

    if (lead.converted_application_id) {
      const applicationId = lead.converted_application_id;
      try {
        if (includeApplicationLifecycle) {
          const [
            application,
            documentChecklist,
            eligibilityDetail,
            assessmentPanel,
            interviewPanel,
            selectionPanel,
            offerPanel,
            confirmationPanel,
            handoverPanel,
          ] = await Promise.all([
            getApplication(applicationId),
            getApplicationDocumentChecklist(applicationId),
            getEligibilityReview(applicationId),
            getApplicationAssessmentPanel(applicationId),
            getApplicationInterviewPanel(applicationId),
            getApplicationSelectionPanel(applicationId),
            getApplicationOfferPanel(applicationId),
            getApplicationConfirmationPanel(applicationId),
            getApplicationHandoverPanel(applicationId),
          ]);
          applicationNumber = application.application_number;
          applicationStatus = application.status;
          applicationStages = deriveApplicationLifecycleStages({
            application,
            documentCompleteness: documentChecklist.completeness,
            eligibilityDetail,
            assessmentPanel,
            interviewPanel,
            selectionPanel,
            offerPanel,
            confirmationPanel,
            handoverPanel,
          });
        } else {
          // Fast path: one application row for number/status only.
          const application = await getApplication(applicationId);
          applicationNumber = application.application_number;
          applicationStatus = application.status;
        }
      } catch {
        applicationStages = null;
      }
    }

    return {
      lead,
      followups,
      calls,
      crmEvents,
      assignmentEvents,
      communicationJobs,
      applicationStages,
      applicationNumber,
      applicationStatus,
    };
  } catch {
    return null;
  }
}
