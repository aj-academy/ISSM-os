import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { CoordinatorEnrolmentsDesk } from "@/components/academics/desk/coordinator-enrolments-desk";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listScopedEnrolments } from "@/server/services/academic-mapping/enrolments";

export const dynamic = "force-dynamic";

export default async function CoordinatorEnrolmentsPage() {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: Record<string, unknown>[] = [];

  if (configured) {
    try {
      rows = (await listScopedEnrolments()) as Record<string, unknown>[];
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Enrolments could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Students"
      backFallbackHref={academicsPath("/academics/coordinator")}
    >
      {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
      {loadError ? <p className="text-destructive">{loadError}</p> : null}
      {configured && !loadError ? <CoordinatorEnrolmentsDesk rows={rows} /> : null}
    </AcademicsDeskPageChrome>
  );
}
