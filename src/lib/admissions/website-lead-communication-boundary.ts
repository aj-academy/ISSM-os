/**
 * Website lead → communication integration boundary.
 *
 * Website intake creates CRM leads and assignment timeline events through the
 * existing intake engine. Outbound student/staff messaging depends on the
 * Admissions automation + communication workers already in the product.
 *
 * This module intentionally does NOT enqueue email/WhatsApp jobs and does NOT
 * import unfinished Email PR #321 code. It documents the approved event surface
 * so site/CRM completion stays compatible with future communication activation.
 */

export const WEBSITE_LEAD_COMMUNICATION_BOUNDARY = {
  version: "2026-11-11.v1",
  /** Always produced by intake when a new lead is created and assigned. */
  crmTimelineEvents: ["LEAD_ASSIGNED", "ASSIGNMENT_ENGINE_APPLIED"] as const,
  /**
   * Optional automation rules institutions may enable after email provider
   * activation and business consent review. Not installed by this branch.
   */
  recommendedAutomationHooks: [
    {
      eventType: "LEAD_ASSIGNED",
      channel: "EMAIL",
      recipientType: "ASSIGNED_COUNSELLOR",
      purpose: "Notify assigned counsellor of a new website lead",
      defaultInstalled: false,
      dependency: "Admissions automation engine + email provider secrets + approved template",
    },
    {
      eventType: "LEAD_ASSIGNED",
      channel: "EMAIL",
      recipientType: "APPLICANT",
      purpose: "Optional student acknowledgement of website enquiry",
      defaultInstalled: false,
      dependency:
        "Product consent + Email PR #321 / provider activation; do not enable without approval",
    },
  ] as const,
  whatsapp: {
    enabledByThisBranch: false,
    requires: [
      "Explicit marketing opt-in stored on the lead/consent field",
      "WABA provider activation",
      "Approved Meta template",
      "Automation rule with WhatsApp channel (not default)",
    ],
  },
  outboundNotificationsEnabledByDefault: false,
} as const;

export function websiteLeadNotificationsAreGated(): boolean {
  return WEBSITE_LEAD_COMMUNICATION_BOUNDARY.outboundNotificationsEnabledByDefault === false;
}
