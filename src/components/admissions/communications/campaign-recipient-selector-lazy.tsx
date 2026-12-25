"use client";

import dynamic from "next/dynamic";
import { IssmLoader } from "@/components/ux/issm-loader";
import type { RecipientSelectorChannel } from "@/lib/admissions/communications/recipient-selector-policy";

const CampaignRecipientSelector = dynamic(
  () =>
    import("@/components/admissions/communications/campaign-recipient-selector").then(
      (mod) => mod.CampaignRecipientSelector,
    ),
  {
    loading: () => <IssmLoader variant="section" label="Loading CRM recipients…" />,
  },
);

export function CampaignRecipientSelectorLazy({
  channel,
}: {
  channel: RecipientSelectorChannel;
}) {
  return <CampaignRecipientSelector channel={channel} />;
}
