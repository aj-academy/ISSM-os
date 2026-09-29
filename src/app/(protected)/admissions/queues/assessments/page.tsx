import { DashboardShell } from "@/components/layout/dashboard-shell";
import { OperationalQueueWorkspace } from "@/components/admissions/operational-queue-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ASSESSMENT_QUEUE_HREF } from "@/lib/navigation/module-links";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  listAssessmentQueue,
  type AssessmentQueueBucket,
  type OperationalQueueRow,
} from "@/server/services/admissions/operational-queues";

export const dynamic = "force-dynamic";

const QUEUES: AssessmentQueueBucket[] = [
  "NEEDS_SCHEDULING",
  "UPCOMING",
  "AWAITING_RESULT",
  "COMPLETED",
];

const FILTERS = [
  { value: "NEEDS_SCHEDULING", label: "Needs scheduling" },
  { value: "UPCOMING", label: "Upcoming" },
  { value: "AWAITING_RESULT", label: "Awaiting result" },
  { value: "COMPLETED", label: "Completed" },
] as const;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseQueue(raw: string | undefined): AssessmentQueueBucket {
  if (raw && (QUEUES as string[]).includes(raw)) return raw as AssessmentQueueBucket;
  return "NEEDS_SCHEDULING";
}

export default async function AdmissionsAssessmentsQueuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const queue = parseQueue(first(params.queue));

  let loadError: string | undefined;
  let rows: OperationalQueueRow[] = [];

  if (configured) {
    try {
      rows = await listAssessmentQueue({ queue });
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Assessment queue could not be loaded.";
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title="Assessment queue"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="assessment-queue"
      module="ADMISSIONS"
      pageSubtitle="Operational review queues"
    >
      <OperationalQueueWorkspace
        title="Assessment queue"
        description="Eligible applications that need scheduling, upcoming attempts, results, or completed assessments."
        basePath={ASSESSMENT_QUEUE_HREF}
        activeQueue={queue}
        filters={[...FILTERS]}
        rows={rows}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
        emptyTitle="No applications in this assessment queue"
        emptyDescription="Try another filter or schedule assessments from an eligible application."
      />
    </DashboardShell>
  );
}
