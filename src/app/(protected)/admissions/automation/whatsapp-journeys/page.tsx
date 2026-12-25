import { WHATSAPP_AUTOMATION_HREF } from "@/lib/admissions/communications/center-routes";
import { redirectLegacyCommunicationsRoute } from "@/lib/admissions/communications/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function AdmissionsWhatsAppJourneysPage() {
  redirectLegacyCommunicationsRoute(WHATSAPP_AUTOMATION_HREF, {}, { tab: "journeys" });
}
