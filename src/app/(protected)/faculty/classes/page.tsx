import {
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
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

  return (
    <>

      <div className="space-y-3">
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-muted-foreground">No active class assignments yet.</p>
        ) : null}
        {rows.length > 0 ? (
          <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
            <table className="academic-table min-w-[640px]">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Class</th>
                  <th className="academic-col-actions w-[120px]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const subject = nameOf(row.subjects);
                  return (
                    <tr key={String(row.id)}>
                      <td>{subject}</td>
                      <td className="max-w-[360px] truncate">
                        {nameOf(row.programmes)} · {nameOf(row.batches)} · {nameOf(row.semesters)} ·{" "}
                        {nameOf(row.sections)}
                      </td>
                      <td className="academic-col-actions">
                        <AcademicIconActions>
                          <AcademicIconLink
                            label={`Open class ${subject}`}
                            icon="open"
                            href={`/academics/faculty/classes/${String(row.id)}`}
                            data-action="OPEN"
                            data-record-id={String(row.id)}
                          />
                        </AcademicIconActions>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    
    </>
  );
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}
