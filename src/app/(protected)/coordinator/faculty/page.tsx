import Link from "next/link";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { CoordinatorFacultyDeskTable } from "@/components/academics/desk/coordinator-faculty-desk-table";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { academicsPath } from "@/lib/modules/paths";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listCoordinatorFacultyDirectory } from "@/server/services/academic-mapping/coordinator-faculty-directory";

export const dynamic = "force-dynamic";

export default async function CoordinatorFacultyPage() {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: Awaited<ReturnType<typeof listCoordinatorFacultyDirectory>> = [];

  if (configured) {
    try {
      rows = await listCoordinatorFacultyDirectory();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Faculty could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Faculty"
      backFallbackHref={academicsPath("/academics/coordinator")}
    >
      <div className="space-y-4 text-sm">
        <p className="text-[13px] text-[var(--issm-muted)]">
          Campus faculty available for subject assignments in your scope. Assignment details come
          from Teaching Assignments. Class Teacher changes remain Admin-only.
        </p>

        <AcademicsDeskKpiChips
          items={[{ key: "faculty", label: "Faculty", value: configured ? rows.length : null }]}
          unavailable={!configured}
          ariaLabel="Faculty counts"
        />

        {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && !loadError ? <CoordinatorFacultyDeskTable rows={rows} /> : null}

        <p className="text-[12px] text-muted-foreground">
          To assign subject faculty, open{" "}
          <Link
            className="font-semibold text-[var(--issm-navy)] underline-offset-2 hover:underline"
            href="/academics/coordinator/scheduling?step=allocate"
          >
            Teaching Assignments
          </Link>
          .
        </p>
      </div>
    </AcademicsDeskPageChrome>
  );
}
