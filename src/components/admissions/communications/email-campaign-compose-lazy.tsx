"use client";

import dynamic from "next/dynamic";
import { IssmLoader } from "@/components/ux/issm-loader";

const EmailCampaignCompose = dynamic(
  () =>
    import("@/components/admissions/communications/email-campaign-compose").then(
      (mod) => mod.EmailCampaignCompose,
    ),
  { loading: () => <IssmLoader variant="section" label="Loading email campaign composer…" /> },
);

export function EmailCampaignComposeLazy() {
  return <EmailCampaignCompose />;
}
