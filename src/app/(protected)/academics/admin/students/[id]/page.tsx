import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicStudentEmailButton } from "@/components/academic/academic-student-email-button";
import { StudentProfileDetailView } from "@/components/academic/student-profile-detail-view";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listTransferTargetCampuses,
  sessionMayInitiateAcademicCampusTransfer,
} from "@/server/services/campuses/transfer";
import { loadStudentProfileOverview } from "@/server/services/student-management/student-workspace";
import type { TransferCampusTarget } from "@/components/academic/transfer-campus-modal";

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
  let record = null;
  let currentCampusLabel = "Not assigned";
  let transferTargets: TransferCampusTarget[] = [];

  if (configured) {
    try {
      // Overview only — avoids the complete-record Promise.all stampede that hit 57014 on Prod.
      // Heavy tabs (attendance/docs/placements) stay empty until opened via modal lazy load.
      record = await loadStudentProfileOverview(id);
      currentCampusLabel = record.currentCampusLabel;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Student profile could not be loaded.";
    }
  }

  if (configured && record && mayTransfer && record.currentCampusId) {
    try {
      transferTargets = (await listTransferTargetCampuses(record.currentCampusId)).map(
        (campus) => ({
          id: campus.id,
          name: campus.name,
          code: campus.code,
        }),
      );
    } catch {
      transferTargets = [];
    }
  }

  return (
    <AcademicsDeskPageChrome
      title={record?.student.full_name ?? "Student profile"}
      backFallbackHref={academicsPath("/academics/admin/students")}
    >
      <div className="space-y-4">
        {/* Nested profile: no students subnav on this route, so keep a parent return. */}
        <AcademicBackLink
          href={academicsPath("/academics/admin/students")}
          label="Back to Students"
        />
        {record ? (
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">
            Current campus:{" "}
            <strong className="font-semibold text-[var(--issm-ink)]">{currentCampusLabel}</strong>
          </p>
        ) : null}
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>This page is unavailable</CardTitle>
              <CardDescription>This page cannot be loaded right now. Try again later or contact your administrator.</CardDescription>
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
        {record ? (
          <StudentProfileDetailView
            record={{ ...record, currentCampusLabel }}
            transferTargets={transferTargets}
            emailActionSlot={
              record.student.user_id ? (
                <AcademicStudentEmailButton
                  studentUserId={record.student.user_id}
                  studentName={record.student.full_name}
                  suggestedTo={record.student.official_email}
                />
              ) : null
            }
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
