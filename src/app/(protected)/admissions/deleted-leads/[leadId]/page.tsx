import Link from "next/link";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import {
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  AdmissionsTimeline,
  type TimelineItem,
} from "@/components/admissions/ui";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsDeletedLeadsMonitorRoute } from "@/server/authz/admissions";
import { getAdmissionsDeletedLeadDetail } from "@/server/services/admissions/deleted-leads-monitor";

export const dynamic = "force-dynamic";

type Params = Promise<{ leadId: string }>;

export default async function AdmissionsDeletedLeadDetailPage({ params }: { params: Params }) {
  await guardAdmissionsDeletedLeadsMonitorRoute();
  const { leadId } = await params;

  let loadError: string | undefined;
  let detail: Awaited<ReturnType<typeof getAdmissionsDeletedLeadDetail>> | null = null;

  if (!isPublicSupabaseConfigured()) {
    loadError = "This page cannot be loaded right now. Try again later or contact your administrator.";
  } else {
    try {
      detail = await getAdmissionsDeletedLeadDetail(leadId);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Deleted lead could not be loaded.";
    }
  }

  const timeline: TimelineItem[] =
    detail?.events.map((event) => ({
      id: event.id,
      title: `Deleted by ${event.deleted_by_name ?? "staff"}`,
      meta: formatAdmissionDateTime(event.deleted_at),
      detail: [
        event.deletion_reason ? `Reason: ${event.deletion_reason}` : null,
        event.deleted_by_role ? `Role: ${event.deleted_by_role}` : null,
        event.recovery_status === "RESTORED"
          ? `Restored${event.restored_by_name ? ` by ${event.restored_by_name}` : ""}`
          : "Recovery: deleted",
      ]
        .filter(Boolean)
        .join(" · "),
      tone: event.recovery_status === "RESTORED" ? "success" : "warning",
    })) ?? [];

  return (
    <>
      <ShellPageChrome pageTitle="Deleted Lead Detail" />
      <div className="space-y-4">
        <AdmissionsPageHeader
          title={detail?.archive.display_name ?? "Deleted lead"}
          description={
            detail
              ? `${detail.archive.lead_number} — read-only deletion history (no restore from this screen).`
              : "Deletion detail"
          }
          actions={
            <Link
              href="/admissions/deleted-leads"
              className="text-sm font-semibold text-[var(--issm-brand)] no-underline hover:underline"
            >
              Back to monitor
            </Link>
          }
        />

        {loadError ? (
          <p className="text-sm text-red-700" role="alert">
            {loadError}
          </p>
        ) : null}

        {detail ? (
          <>
            <AdmissionsSectionCard title="Current recovery snapshot">
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <p>
                  <span className="font-semibold">Status: </span>
                  <AdmissionsStatusBadge
                    label={detail.recoveryStatus === "RESTORED" ? "Restored" : "Deleted"}
                    tone={detail.recoveryStatus === "RESTORED" ? "success" : "warning"}
                  />
                </p>
                <p>
                  <span className="font-semibold">Last deleted: </span>
                  {formatAdmissionDateTime(detail.archive.deleted_at)}
                </p>
                <p>
                  <span className="font-semibold">Deleted by: </span>
                  {detail.archive.deleted_by_name ?? "—"}
                  {detail.archive.deleted_by_role
                    ? ` (${detail.archive.deleted_by_role})`
                    : ""}
                </p>
                <p>
                  <span className="font-semibold">Reason: </span>
                  {detail.archive.deletion_reason ?? "—"}
                </p>
                <p>
                  <span className="font-semibold">Assigned (before): </span>
                  {detail.archive.assigned_to_name ?? "Unassigned"}
                </p>
                <p>
                  <span className="font-semibold">Source: </span>
                  {detail.archive.source ?? "—"}
                </p>
              </div>
            </AdmissionsSectionCard>

            <AdmissionsSectionCard title="Deletion events">
              <AdmissionsTimeline items={timeline} empty="No deletion events recorded." />
            </AdmissionsSectionCard>
          </>
        ) : null}
      </div>
    </>
  );
}