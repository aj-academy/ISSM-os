import { EMAIL_CAMPAIGNS_HREF } from "@/lib/admissions/communications/center-routes";
import { redirectLegacyCommunicationsRoute } from "@/lib/admissions/communications/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationTemplatesPage() {
  redirectLegacyCommunicationsRoute(EMAIL_CAMPAIGNS_HREF, {}, { tab: "templates" });
}
