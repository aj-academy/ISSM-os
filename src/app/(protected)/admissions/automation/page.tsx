import { EMAIL_AUTOMATION_HREF } from "@/lib/admissions/communications/center-routes";
import { redirectLegacyCommunicationsRoute } from "@/lib/admissions/communications/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationPage() {
  redirectLegacyCommunicationsRoute(EMAIL_AUTOMATION_HREF, {}, { tab: "overview" });
}
