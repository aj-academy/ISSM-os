import { WHATSAPP_AUTOMATION_HREF } from "@/lib/admissions/communications/center-routes";
import { redirectLegacyCommunicationsRoute } from "@/lib/admissions/communications/legacy-redirect";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdmissionsWhatsAppOpsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  redirectLegacyCommunicationsRoute(WHATSAPP_AUTOMATION_HREF, await searchParams, { tab: "ops" });
}
