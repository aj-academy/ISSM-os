import { EMAIL_CAMPAIGNS_HREF } from "@/lib/admissions/communications/center-routes";
import { redirectLegacyCommunicationsRoute } from "@/lib/admissions/communications/legacy-redirect";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdmissionsEmailCenterPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  redirectLegacyCommunicationsRoute(EMAIL_CAMPAIGNS_HREF, await searchParams);
}
