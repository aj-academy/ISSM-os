import { EMAIL_AUTOMATION_HREF } from "@/lib/admissions/communications/center-routes";
import { redirectLegacyCommunicationsRoute } from "@/lib/admissions/communications/legacy-redirect";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdmissionsAutomationOperationsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const channel = Array.isArray(params.channel) ? params.channel[0] : params.channel;
  if (String(channel ?? "").toUpperCase() === "WHATSAPP") {
    redirectLegacyCommunicationsRoute(
      "/admissions/communications/whatsapp-campaigns",
      params,
      { tab: "history" },
    );
  }
  redirectLegacyCommunicationsRoute(EMAIL_AUTOMATION_HREF, params, { tab: "history" });
}
