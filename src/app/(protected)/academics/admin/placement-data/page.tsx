import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listPlacementAcademicReadiness,
  type PlacementAcademicReadinessRow,
} from "@/server/services/academic-mapping/placement-readiness";

export const dynamic = "force-dynamic";

export default async function PlacementDataPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: PlacementAcademicReadinessRow[] = [];

  if (configured) {
    try {
      rows = await listPlacementAcademicReadiness();
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Placement academic data could not be loaded.";
    }
  }

  const readyCount = rows.filter((row) => row.placementDataStatus === "Ready").length;

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Placement Data</h1>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Academics is the source of truth. This page shows which student academic records are complete
          for the Placement module to read — it does not copy students into a second database.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Academic readiness for Placement</CardTitle>
          <CardDescription>
            {configured
              ? `${readyCount} of ${rows.length} active enrolments are complete.`
              : "Connect Supabase to review readiness."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!configured ? (
            <p className="text-sm text-muted-foreground">Database is not configured.</p>
          ) : null}
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
          {configured && !loadError && rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active student enrolments yet. Assign programme, batch, semester and section first.
            </p>
          ) : null}
          {rows.length > 0 ? (
            <div className="academic-table-wrap scrollbar-hidden">
              <table className="academic-table min-w-[960px]">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Programme</th>
                    <th>Batch</th>
                    <th>Semester</th>
                    <th>Section</th>
                    <th>Specialization</th>
                    <th>Academic Status</th>
                    <th>Placement Data Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.studentProfileId}>
                      <td>
                        <Link
                          href={`/academics/admin/students/${row.studentProfileId}/academic`}
                          className="font-medium underline-offset-2 hover:underline"
                        >
                          {row.studentName}
                        </Link>
                        <div className="text-[12px] text-[var(--issm-muted)]">{row.registerNumber}</div>
                      </td>
                      <td>{row.programme}</td>
                      <td>{row.batch}</td>
                      <td>{row.semester}</td>
                      <td>{row.section}</td>
                      <td>
                        {specializationAppliesForSemesterSequence(row.semesterSequence)
                          ? row.specialization ?? "—"
                          : "Not required (Sem 1–2)"}
                      </td>
                      <td>{row.academicStatus}</td>
                      <td>
                        {row.placementDataStatus === "Ready" ? (
                          <span className="font-medium text-[var(--issm-ink)]">Ready</span>
                        ) : (
                          <div>
                            <span className="font-medium text-destructive">Incomplete</span>
                            <div className="text-[12px] text-[var(--issm-muted)]">
                              Missing: {row.missing.join(", ")}
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
