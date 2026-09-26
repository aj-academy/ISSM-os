import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Calls / Activities has been superseded by the unified CRM work queue
 * (follow-ups, calls, tasks). Keep this route as a redirect so bookmarked
 * links and the old nav key keep working.
 */
export default function AdmissionsActivitiesPage() {
  redirect("/admissions/work");
}
