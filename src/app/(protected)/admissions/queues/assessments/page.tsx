import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { OperationalQueueWorkspace } from "@/components/admissions/operational-queue-workspace";
import { retainAllowedIds } from "@/lib/admissions/command-center-filters";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ASSESSMENT_QUEUE_HREF } from "@/lib/navigation/module-links";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { normalizeOperationalQueueUniversityId } from "@/lib/admissions/operational-queue";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import { listAwardingUniversities } from "@/server/services/admissions/awarding-universities";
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
  const awardingUniversityId = normalizeOperationalQueueUniversityId(
    first(params.awardingUniversityId),
  );

  let loadError: string | undefined;
  let rows: OperationalQueueRow[] = [];
  let universities: Array<{ id: string; name: string }> = [];

  if (configured) {
    try {
      universities = await listAwardingUniversities({ status: "ACTIVE" });
    } catch {
      universities = [];
    }
    try {
      const drill = await commandCenterDrillDownForParams(params);
      rows = retainAllowedIds(
        await listAssessmentQueue({ queue, awardingUniversityId }),
        (row) => row.applicationId,
        drill ? drill.applicationIds : null,
      );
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
    <>
      <ShellPageChrome
        pageTitle="Assessment queue"
        pageSubtitle="Operational review queues"
      />


      <OperationalQueueWorkspace
        title="Assessment queue"
        description="Eligible applications that need scheduling, upcoming attempts, results, or completed assessments."
        basePath={ASSESSMENT_QUEUE_HREF}
        activeQueue={queue}
        filters={[...FILTERS]}
        rows={rows}
        universities={universities}
        awardingUniversityId={awardingUniversityId}
        configured={configured}
        loadError={loadError}
        roleLabel={roleLabel}
        emptyTitle="No applications in this assessment queue"
        emptyDescription="Try another filter or schedule assessments from an eligible application."
      />
    
    </>
  );
}
