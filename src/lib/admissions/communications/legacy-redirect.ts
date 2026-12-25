import { redirect } from "next/navigation";
import {
  buildCommunicationsRedirect,
  type CommunicationsSearchParams,
} from "@/lib/admissions/communications/center-routes";

export function redirectLegacyCommunicationsRoute(
  destination: string,
  searchParams: CommunicationsSearchParams = {},
  extras?: Record<string, string>,
): never {
  redirect(buildCommunicationsRedirect(destination, searchParams, extras));
}
