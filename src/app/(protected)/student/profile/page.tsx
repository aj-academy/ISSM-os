import Link from "next/link";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { StudentSelfProfileForm } from "@/components/people/student-self-profile-form";
import { academicsPath } from "@/lib/modules/paths";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { computeStudentProfileCompletion } from "@/lib/academic/student-profile-completion";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listOwnStudentEnrolments } from "@/server/services/academic-mapping/enrolments";
import { getOwnStudentProfile } from "@/server/services/student-management/students";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { STUDENT_STATUS_LABELS } from "@/types/people";

export const dynamic = "force-dynamic";

export default async function StudentOwnProfilePage() {
  await guardRoleRoute(["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let profile = null;
  let enrolments: Record<string, unknown>[] = [];
  let documentCount = 0;

  if (configured) {
    try {
      profile = await getOwnStudentProfile();
      enrolments = (await listOwnStudentEnrolments()) as Record<string, unknown>[];
      const supabase = await createAuthenticatedServerClient();
      const { count } = await supabase
        .from("academic_documents")
        .select("id", { count: "exact", head: true })
        .eq("student_profile_id", profile.id)
        .eq("status", "ACTIVE");
      documentCount = count ?? 0;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your profile could not be loaded.";
    }
  }

  const current = enrolments.find((row) => row.status === "ACTIVE");
  const history = enrolments.filter((row) => row.status === "CLOSED");
  const completion = profile
    ? computeStudentProfileCompletion({
        fullName: profile.full_name,
        officialEmail: profile.official_email,
        mobile: profile.mobile,
        registerNumber: profile.register_number,
        documentCount,
        requiredDocumentCount: 1,
      })
    : null;

  return (
    <AcademicsDeskPageChrome
      title="Profile"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
    >
      <div className="space-y-4">
      {completion ? (
        <Card>
          <CardHeader className="space-y-1 p-4 pb-2">
            <CardTitle className="text-base">Profile completion</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 p-4 pt-0 text-sm">
            <p className="text-2xl font-semibold tabular-nums">{completion.percent}%</p>
            {completion.missing.length > 0 ? (
              <p className="text-muted-foreground">Missing: {completion.missing.join(", ")}</p>
            ) : (
              <p className="text-muted-foreground">Profile and documents look complete.</p>
            )}
            <Link
              href={academicsPath("/academics/student/documents")}
              className="text-sm font-medium text-primary hover:underline"
            >
              Open Documents
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="space-y-1 p-4 pb-2">
          <CardTitle className="text-base">Student identity</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 p-4 pt-0 sm:grid-cols-2">
          {!configured ? (
            <p className="sm:col-span-2 text-muted-foreground">
              Database is not configured. Your profile will appear after Supabase is connected.
            </p>
          ) : null}
          {loadError ? <p className="sm:col-span-2 text-destructive">{loadError}</p> : null}
          {profile ? (
            <>
              <p>
                <span className="text-muted-foreground">Register number</span>
                <br />
                {profile.register_number}
              </p>
              <p>
                <span className="text-muted-foreground">Name</span>
                <br />
                {profile.full_name}
              </p>
              <p>
                <span className="text-muted-foreground">Official email</span>
                <br />
                {profile.official_email}
              </p>
              <p>
                <span className="text-muted-foreground">Mobile</span>
                <br />
                {profile.mobile ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Status</span>
                <br />
                {STUDENT_STATUS_LABELS[profile.status]}
              </p>
              <div className="sm:col-span-2 rounded-md border border-[var(--issm-line)] p-3">
                <p className="mb-2 text-[13px] font-semibold">Academic details (Admin-controlled)</p>
                {!current ? (
                  <p className="text-muted-foreground">No active academic placement yet.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <p>Programme: {nameOf(current.programmes)}</p>
                    <p>Batch: {nameOf(current.batches)}</p>
                    <p>Semester: {nameOf(current.semesters)}</p>
                    <p>Section: {nameOf(current.sections)}</p>
                    {specializationAppliesForSemesterSequence(sequenceOf(current.semesters)) ? (
                      <p>Specialization: {nameOf(current.specializations)}</p>
                    ) : null}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>

      {profile ? <StudentSelfProfileForm initialMobile={profile.mobile} /> : null}

      {history.length > 0 ? (
        <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
          <table className="academic-table min-w-[640px]">
            <thead>
              <tr>
                <th>Programme</th>
                <th>Batch</th>
                <th>Semester</th>
                <th>Section</th>
                <th>Specialization</th>
                <th>From</th>
                <th>To</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={String(row.id)}>
                  <td>{nameOf(row.programmes)}</td>
                  <td>{nameOf(row.batches)}</td>
                  <td>{nameOf(row.semesters)}</td>
                  <td>{nameOf(row.sections)}</td>
                  <td>
                    {specializationAppliesForSemesterSequence(sequenceOf(row.semesters))
                      ? nameOf(row.specializations)
                      : "Not required"}
                  </td>
                  <td>{String(row.effective_from)}</td>
                  <td>{row.effective_to ? String(row.effective_to) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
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

function sequenceOf(value: unknown) {
  if (value && typeof value === "object" && "sequence_no" in value) {
    return Number((value as { sequence_no?: number }).sequence_no ?? 0);
  }
  return null;
}
