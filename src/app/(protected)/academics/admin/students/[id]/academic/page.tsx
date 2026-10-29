import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { EnrolmentForm } from "@/components/academic-mapping/placement-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listStudentEnrolments } from "@/server/services/academic-mapping/enrolments";
import { getStudentById } from "@/server/services/student-management/students";

export const dynamic = "force-dynamic";

export default async function StudentAcademicPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let student = null;
  let enrolments: Record<string, unknown>[] = [];
  let options = await listAcademicSelectOptions().catch(() => null);

  if (configured) {
    try {
      student = await getStudentById(id);
      enrolments = (await listStudentEnrolments(id)) as Record<string, unknown>[];
      options = options ?? (await listAcademicSelectOptions());
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Academic details could not be loaded.";
    }
  }

  const current = enrolments.find((row) => row.status === "ACTIVE");

  return (
    <div className="space-y-6">
      <AcademicBackLink href={`/academics/admin/students/${id}`} />
      {!configured ? (
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>Connect Supabase before assigning academic details.</CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      {student ? (
        <Card>
          <CardHeader>
            <CardTitle>{student.full_name}</CardTitle>
            <CardDescription>{student.register_number}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            {current ? (
              <CurrentPlacement row={current} />
            ) : (
              <p>No active enrolment. Assign programme, batch, semester, and section below.</p>
            )}
            <Button asChild size="compact" variant="outline">
              <Link href={`/academics/admin/documents?owner=STUDENT:${student.id}`}>
                Upload Documents
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {configured && student && options ? (
        <Card>
          <CardHeader>
            <CardTitle>{current ? "Progress student" : "Assign initial enrolment"}</CardTitle>
            <CardDescription>
              {current
                ? "Confirm the new programme, batch, semester, and section. The current enrolment is closed, not overwritten."
                : "Select programme, batch, semester, and section from academic masters."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EnrolmentForm
              studentProfileId={student.id}
              mode={current ? "progress" : "assign"}
              options={options}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Academic history</CardTitle>
        </CardHeader>
        <CardContent>
          {enrolments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No academic history yet.</p>
          ) : (
            <HistoryTable rows={enrolments} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function CurrentPlacement({ row }: { row: Record<string, unknown> }) {
  const sequence = semesterSequence(row.semesters);
  const showSpecialization = specializationAppliesForSemesterSequence(sequence);
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <p>Programme: {label(row.programmes)}</p>
      <p>Batch: {label(row.batches)}</p>
      <p>Semester: {label(row.semesters)}</p>
      <p>Section: {label(row.sections)}</p>
      {showSpecialization ? <p>Specialization: {label(row.specializations)}</p> : null}
      <p>From {String(row.effective_from)}</p>
    </div>
  );
}

function HistoryTable({ rows }: { rows: Record<string, unknown>[] }) {
  return (
    <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
      <table className="academic-table min-w-[820px]">
        <thead>
          <tr>
            <th>Programme</th>
            <th>Batch</th>
            <th>Semester</th>
            <th>Section</th>
            <th>Specialization</th>
            <th>Dates</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const sequence = semesterSequence(row.semesters);
            const showSpecialization = specializationAppliesForSemesterSequence(sequence);
            return (
              <tr key={String(row.id)}>
                <td>{label(row.programmes)}</td>
                <td>{label(row.batches)}</td>
                <td>{label(row.semesters)}</td>
                <td>{label(row.sections)}</td>
                <td>{showSpecialization ? label(row.specializations) : "Not required"}</td>
                <td>
                  {String(row.effective_from)}
                  {row.effective_to ? ` → ${String(row.effective_to)}` : ""}
                </td>
                <td>{String(row.status)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function label(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    const row = value as { code?: string; name?: string };
    return row.code ? `${row.code} — ${row.name}` : String(row.name);
  }
  return "—";
}

function semesterSequence(value: unknown) {
  if (value && typeof value === "object" && "sequence_no" in value) {
    return Number((value as { sequence_no?: number }).sequence_no ?? 0);
  }
  return null;
}
