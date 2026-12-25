export function whatsappCampaignJobIdempotencyKey(campaignId: string, leadId: string): string {
  return `whatsapp-campaign:${campaignId}:${leadId}`;
}

export function estimateWhatsAppBillableMessages(eligibleCount: number): {
  billable: number;
  monetaryEstimate: null;
  pricingNote: string;
} {
  return {
    billable: Math.max(0, eligibleCount),
    monetaryEstimate: null,
    pricingNote: "Monetary estimates are shown only when verified Meta pricing is configured.",
  };
}
