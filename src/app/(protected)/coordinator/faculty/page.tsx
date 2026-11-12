import Link from "next/link";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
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
    <div className="space-y-4 text-sm">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Faculty</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Campus faculty available for subject assignments in your scope. Assignment details come
          from Teaching Assignments. Class Teacher changes remain Admin-only.
        </p>
      </div>

      {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
      {loadError ? <p className="text-destructive">{loadError}</p> : null}
      {configured && !loadError && rows.length === 0 ? (
        <p className="py-6 text-muted-foreground">
          No faculty are available on your campus for teaching assignments yet.
        </p>
      ) : null}

      {rows.length > 0 ? (
        <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
          <table className="academic-table min-w-[720px]">
            <thead>
              <tr>
                <th>Faculty</th>
                <th>Department</th>
                <th>Status</th>
                <th>Active assignments</th>
                <th>Subjects / classes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.facultyProfileId}>
                  <td className="font-medium text-[var(--issm-navy)]">
                    {row.employeeId} — {row.fullName}
                    {row.designation ? (
                      <span className="mt-0.5 block text-[12px] font-normal text-muted-foreground">
                        {row.designation}
                      </span>
                    ) : null}
                  </td>
                  <td>{row.department || "—"}</td>
                  <td>{row.status}</td>
                  <td>{row.activeAssignmentCount}</td>
                  <td className="max-w-[360px]">
                    {row.assignedClasses.length === 0 ? (
                      <span className="text-muted-foreground">No active teaching assignments</span>
                    ) : (
                      <ul className="space-y-1 text-[12px]">
                        {row.assignedClasses.slice(0, 4).map((label) => (
                          <li key={label} className="truncate">
                            {label}
                          </li>
                        ))}
                        {row.assignedClasses.length > 4 ? (
                          <li className="text-muted-foreground">
                            +{row.assignedClasses.length - 4} more
                          </li>
                        ) : null}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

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
  );
}
