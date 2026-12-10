import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { FacultyClassesDeskTable } from "@/components/academics/desk/faculty-classes-desk-table";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listOwnFacultyAssignmentsLabeled } from "@/server/services/academic-mapping/assignments";

export const dynamic = "force-dynamic";

export default async function FacultyClassesPage() {
  await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: Record<string, unknown>[] = [];

  if (configured) {
    try {
      rows = (await listOwnFacultyAssignmentsLabeled()) as Record<string, unknown>[];
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your classes could not be loaded.";
    }
  }

  const deskRows = rows.map((row) => ({
    id: String(row.id),
    subject: nameOf(row.subjects),
    classLabel: `${nameOf(row.programmes)} · ${nameOf(row.batches)} · ${nameOf(row.semesters)} · ${nameOf(row.sections)}`,
  }));

  return (
    <AcademicsDeskPageChrome
      title="Classes"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <div className="space-y-3">
        <AcademicsDeskKpiChips
          items={[{ key: "classes", label: "Classes", value: configured ? deskRows.length : null }]}
          unavailable={!configured}
          ariaLabel="Class counts"
        />
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && !loadError ? <FacultyClassesDeskTable rows={deskRows} /> : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}
