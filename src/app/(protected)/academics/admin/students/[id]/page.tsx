import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicStudentEmailButton } from "@/components/academic/academic-student-email-button";
import {
  TransferCampusLauncher,
  type TransferCampusTarget,
} from "@/components/academic/transfer-campus-modal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listStudentCampusTransferHistory,
  listTransferTargetCampuses,
  sessionMayInitiateAcademicCampusTransfer,
  type CampusTransferHistoryRow,
} from "@/server/services/campuses/transfer";
import {
  getStudentCurrentCampusId,
  getStudentCurrentCampusLabel,
} from "@/server/services/campuses/transfer-display";
import { getStudentById } from "@/server/services/student-management/students";
import { STUDENT_STATUS_LABELS } from "@/types/people";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function StudentProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const mayTransfer = sessionMayInitiateAcademicCampusTransfer(session);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let campusError: string | undefined;
  let student = null;
  let currentCampusLabel = "Not assigned";
  let transferTargets: TransferCampusTarget[] = [];
  let transferHistory: CampusTransferHistoryRow[] = [];

  if (configured) {
    try {
      student = await getStudentById(id);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Student profile could not be loaded.";
    }
  }

  if (configured && student) {
    try {
      const currentCampusId = await getStudentCurrentCampusId(student.id);
      currentCampusLabel = await getStudentCurrentCampusLabel(student.id);
      transferHistory = await listStudentCampusTransferHistory(student.id);
      if (mayTransfer && currentCampusId) {
        transferTargets = (await listTransferTargetCampuses(currentCampusId)).map((campus) => ({
          id: campus.id,
          name: campus.name,
          code: campus.code,
        }));
      }
    } catch (error) {
      campusError = isAppError(error) ? error.safeMessage : "Current campus could not be loaded.";
    }
  }

  return (
      <div className="space-y-4">
        <AcademicBackLink href="/academics/admin/students" />
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>Database is not configured</CardTitle>
              <CardDescription>Connect Supabase before viewing live profiles.</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {loadError ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to load profile</CardTitle>
              <CardDescription>{loadError}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {campusError ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to load current campus</CardTitle>
              <CardDescription>{campusError}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {student ? (
          <Card>
            <CardHeader>
              <CardTitle>{student.full_name}</CardTitle>
              <CardDescription>{STUDENT_STATUS_LABELS[student.status]}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <p><span className="text-muted-foreground">Register number</span><br />{student.register_number}</p>
              <p><span className="text-muted-foreground">Official email</span><br />{student.official_email}</p>
              <p><span className="text-muted-foreground">Mobile</span><br />{student.mobile ?? "—"}</p>
              <p><span className="text-muted-foreground">Status</span><br />{student.status}</p>
              <p><span className="text-muted-foreground">Current campus</span><br />{currentCampusLabel}</p>
              <div className="sm:col-span-2 flex flex-wrap gap-2">
                <Button asChild variant="outline">
                  <Link href={`/academics/admin/students/${student.id}/academic`}>Academic details</Link>
                </Button>
                {student.user_id ? (
                  <AcademicStudentEmailButton
                    studentUserId={student.user_id}
                    studentName={student.full_name}
                    suggestedTo={student.official_email}
                  />
                ) : null}
                <Button asChild>
                  <Link href={`/academics/admin/documents?owner=STUDENT:${student.id}`}>
                    Upload Documents
                  </Link>
                </Button>
                {mayTransfer ? (
                  <TransferCampusLauncher
                    studentProfileId={student.id}
                    studentName={student.full_name}
                    currentCampusLabel={currentCampusLabel}
                    targets={transferTargets}
                  />
                ) : null}
              </div>
            </CardContent>
          </Card>
        ) : null}
        {student && transferHistory.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>Transfer history</CardTitle>
              <CardDescription>Campus moves stay separate from the original admission snapshot.</CardDescription>
            </CardHeader>
            <CardContent className="issm-table-scroll">
              <table className="min-w-full text-left text-[13px]">
                <thead className="text-[12px] text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">From</th>
                    <th className="py-2 pr-3 font-medium">To</th>
                    <th className="py-2 pr-3 font-medium">Effective Date</th>
                    <th className="py-2 pr-3 font-medium">Reason</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Initiated By</th>
                    <th className="py-2 font-medium">Completed At</th>
                  </tr>
                </thead>
                <tbody>
                  {transferHistory.map((row) => (
                    <tr key={row.id} className="border-t">
                      <td className="py-2 pr-3">{row.fromCampusName}</td>
                      <td className="py-2 pr-3">{row.toCampusName}</td>
                      <td className="py-2 pr-3">{row.effectiveOn}</td>
                      <td className="py-2 pr-3">{row.reason || "—"}</td>
                      <td className="py-2 pr-3">
                        {row.status === "COMPLETED"
                          ? "Completed"
                          : row.status === "READY_FOR_ALLOCATION"
                            ? "Ready for allocation"
                            : "Closed"}
                      </td>
                      <td className="py-2 pr-3">{row.initiatedByName || "—"}</td>
                      <td className="py-2">{row.completedAt ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ) : null}
      </div>
  );
}
