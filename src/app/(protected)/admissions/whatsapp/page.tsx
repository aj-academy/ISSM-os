import { WHATSAPP_CAMPAIGNS_HREF } from "@/lib/admissions/communications/center-routes";
import { redirectLegacyCommunicationsRoute } from "@/lib/admissions/communications/legacy-redirect";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdmissionsWhatsAppInboxPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  redirectLegacyCommunicationsRoute(WHATSAPP_CAMPAIGNS_HREF, await searchParams, { tab: "inbox" });
}
