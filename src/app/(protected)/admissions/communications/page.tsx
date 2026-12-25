import { redirect } from "next/navigation";
import { EMAIL_CAMPAIGNS_HREF } from "@/lib/admissions/communications/center-routes";

export default function AdmissionsCommunicationsIndexPage() {
  redirect(EMAIL_CAMPAIGNS_HREF);
}
