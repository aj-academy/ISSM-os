import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsCrmWorkQueueWorkspace } from "@/components/admissions/crm-work-queue-workspace";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  commandCenterListSuppressions,
  isCommandCenterFilterEmpty,
  parseCommandCenterFilters,
  retainAllowedIds,
} from "@/lib/admissions/command-center-filters";
import { admissionWorkQueueQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import {
  getWorkQueue,
  getWorkQueueCounts,
  listLeadsAwaitingFirstContact,
} from "@/server/services/admissions/work-queue";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function toLoadFailureMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

async function WorkQueueStream({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;

  // Schema soft-coerces unknown filter values to safe defaults (never throws on bad URLs).
  const query = admissionWorkQueueQuerySchema.parse({
    scope: first(params.scope),
    bucket: first(params.bucket),
    counsellorId: first(params.counsellorId),
    programmeId: first(params.programmeId),
    activityType: first(params.activityType),
    status: first(params.status),
    date: first(params.date),
  });

  const followUpType = (first(params.followUpType) ?? "").trim().toUpperCase();
  const commandFilters = parseCommandCenterFilters(params);
  const suppressions = commandCenterListSuppressions(commandFilters);
  const scope = query.scope === "TEAM" && !ctx.canManageLeadOps ? "MY" : query.scope;
  const effectiveQuery = { ...query, scope };

  let loadError: string | undefined;
  let accessDenied: string | undefined;
  let secondaryError: string | undefined;
  let items: Awaited<ReturnType<typeof getWorkQueue>> = [];
  let counts: Awaited<ReturnType<typeof getWorkQueueCounts>> = {
    TODAY: 0,
    OVERDUE: 0,
    UPCOMING: 0,
    COMPLETED: 0,
  };
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let awaitingFirstContact: Awaited<ReturnType<typeof listLeadsAwaitingFirstContact>> = {
    items: [],
    slaMinutes: null,
  };

  if (configured) {
    try {
      const drill = isCommandCenterFilterEmpty(commandFilters)
        ? null
        : await commandCenterDrillDownForParams(params);
      const leadIds = drill?.leadIds ?? null;
      const programmeId = drill && suppressions.leadProgramme ? "" : query.programmeId;
      const counsellorId = drill && suppressions.leadAssignee ? "" : query.counsellorId;
      const scopedQuery = { ...effectiveQuery, programmeId, counsellorId };

      // Core queue must succeed or fail as a unit — never substitute empty rows for a failure.
      const [rows, bucketCounts] = await Promise.all([
        getWorkQueue(scopedQuery, leadIds),
        getWorkQueueCounts(
          scope,
          {
            counsellorId: counsellorId || undefined,
            programmeId: programmeId || undefined,
            activityType: query.activityType,
            date: query.date || undefined,
          },
          leadIds,
        ),
      ]);
      items = rows;
      counts = bucketCounts;

      // Secondary panels: surface their own failure without wiping a successful queue.
      const supabase = await createAuthenticatedServerClient();
      const secondaryResults = await Promise.allSettled([
        ctx.canManageLeadOps ? listAssignableLeadStaff() : Promise.resolve([]),
        listLeadsAwaitingFirstContact(scope),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .eq("status", "ACTIVE")
          .order("code"),
      ]);

      const [staffResult, awaitingResult, programmeResult] = secondaryResults;

      if (staffResult.status === "fulfilled") {
        staffOptions = staffResult.value;
      } else {
        secondaryError = toLoadFailureMessage(
          staffResult.reason,
          "Team filter options could not be loaded.",
        );
      }

      if (awaitingResult.status === "fulfilled") {
        awaitingFirstContact = {
          ...awaitingResult.value,
          items: retainAllowedIds(awaitingResult.value.items, (item) => item.id, leadIds),
        };
      } else {
        secondaryError =
          secondaryError ??
          toLoadFailureMessage(
            awaitingResult.reason,
            "Awaiting first-contact leads could not be loaded.",
          );
      }

      if (programmeResult.status === "fulfilled") {
        if (programmeResult.value.error) {
          secondaryError =
            secondaryError ?? "Programme filter options could not be loaded.";
        } else {
          programmes = (programmeResult.value.data ?? []) as typeof programmes;
        }
      } else {
        secondaryError =
          secondaryError ??
          toLoadFailureMessage(
            programmeResult.reason,
            "Programme filter options could not be loaded.",
          );
      }
    } catch (error) {
      if (isAppError(error) && error.code === "FORBIDDEN") {
        accessDenied = error.safeMessage;
      } else {
        loadError = toLoadFailureMessage(error, "Work queue could not be loaded.");
      }
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <AdmissionsCrmWorkQueueWorkspace
      items={items}
      awaitingFirstContact={awaitingFirstContact}
      counts={counts}
      filters={{
        scope,
        bucket: query.bucket,
        counsellorId: query.counsellorId,
        programmeId: query.programmeId,
        activityType: query.activityType,
        date: query.date,
        followUpType: followUpType || undefined,
      }}
      staffOptions={staffOptions}
      programmes={programmes}
      institutionId={ctx.session.user.institution_id}
      canManageLeadOps={ctx.canManageLeadOps}
      configured={configured}
      loadError={loadError}
      accessDenied={accessDenied}
      secondaryError={secondaryError}
      roleLabel={roleLabel}
    />
  );
}

export default async function AdmissionsWorkQueuePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <>
      <ShellPageChrome pageTitle="Follow-ups / My Work" />
      <Suspense fallback={<AdmissionsRoutePending label="Opening work queue…" />}>
        <WorkQueueStream searchParams={searchParams} />
      </Suspense>
    </>
  );
}
