"use client";

import {
  LeadCrmWorkspace,
  type LeadCrmWorkspaceProps,
} from "@/components/admissions/lead-crm-workspace";

/**
 * Lead Detail entry point. The premium CRM workspace lives in
 * `lead-crm-workspace.tsx`; this wrapper keeps the existing import path stable.
 */
export function AdmissionsLeadDetail(props: LeadCrmWorkspaceProps) {
  return <LeadCrmWorkspace {...props} />;
}
