import {
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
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
    <div className="space-y-4 text-sm">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Students</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Enrolments visible inside your assigned academic scope. Out-of-scope students are not
          listed.
        </p>
      </div>

      <div className="space-y-3">
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-muted-foreground">No enrolments are visible in your scope.</p>
        ) : null}
        {rows.length > 0 ? (
          <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
            <table className="academic-table min-w-[720px]">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Programme / Batch / Semester / Section</th>
                  <th className="academic-col-actions w-[120px]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const student = row.student_profiles as
                    | { register_number?: string; full_name?: string }
                    | null;
                  const studentLabel =
                    `${student?.register_number ?? ""} · ${student?.full_name ?? ""}`.trim();
                  return (
                    <tr key={String(row.id)}>
                      <td>
                        {student?.register_number} · {student?.full_name}
                      </td>
                      <td className="max-w-[420px] truncate">
                        {nameOf(row.programmes)} / {nameOf(row.batches)} / {nameOf(row.semesters)} /{" "}
                        {nameOf(row.sections)}
                      </td>
                      <td className="academic-col-actions">
                        <AcademicIconActions>
                          <AcademicIconLink
                            label={`View academic record for ${studentLabel || "student"}`}
                            icon="academic"
                            href={`/academics/coordinator/students/${String(row.student_profile_id)}`}
                            data-action="VIEW"
                            data-record-id={String(row.student_profile_id)}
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
    </div>
  );
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}
