"use client";

import dynamic from "next/dynamic";
import { IssmLoader } from "@/components/ux/issm-loader";

const WhatsAppCampaignCompose = dynamic(
  () =>
    import("@/components/admissions/communications/whatsapp-campaign-compose").then(
      (mod) => mod.WhatsAppCampaignCompose,
    ),
  { loading: () => <IssmLoader variant="section" label="Loading WhatsApp campaign composer…" /> },
);

export function WhatsAppCampaignComposeLazy() {
  return <WhatsAppCampaignCompose />;
}
