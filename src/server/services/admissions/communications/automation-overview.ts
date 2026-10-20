import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isOutboundEmailConfigured, resolveEmailProviderKind } from "@/lib/env/server";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import type { AdmissionCommunicationJob } from "@/types/admissions";

export type AutomationOverviewStatus = {
  rulesEnabled: number;
  rulesTotal: number;
  templatesActive: number;
  channelsEnabled: number;
  pendingJobs: number;
  failedJobsRecent: number;
  sentJobsRecent: number;
  remindersDue: number | null;
  emailProviderKind: ReturnType<typeof resolveEmailProviderKind>;
  outboundConfigured: boolean;
  recentJobs: AdmissionCommunicationJob[];
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

/**
 * Read-only operational snapshot for Automation Overview.
 * Counts are institution-scoped. Does not invent delivery percentages.
 */
export async function getAutomationOverviewStatus(): Promise<AutomationOverviewStatus> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    rulesEnabled,
    rulesTotal,
    templatesActive,
    channelsEnabled,
    pendingJobs,
    failedJobsRecent,
    sentJobsRecent,
    recentJobsRes,
  ] = await Promise.all([
    supabase
      .from("admission_automation_rules")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("enabled", true),
    supabase
      .from("admission_automation_rules")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId),
    supabase
      .from("admission_communication_templates")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("active", true),
    supabase
      .from("admission_communication_channels")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("enabled", true),
    supabase
      .from("admission_communication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "PENDING"),
    supabase
      .from("admission_communication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "FAILED")
      .gte("created_at", since),
    supabase
      .from("admission_communication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "SENT")
      .gte("created_at", since),
    supabase
      .from("admission_communication_jobs")
      .select("*")
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  for (const result of [
    rulesEnabled,
    rulesTotal,
    templatesActive,
    channelsEnabled,
    pendingJobs,
    failedJobsRecent,
    sentJobsRecent,
    recentJobsRes,
  ]) {
    if (result.error) {
      logger.error("automation overview query failed", { code: result.error.code });
      throw new AppError("INTERNAL_ERROR");
    }
  }

  let remindersDue: number | null = null;
  const reminders = await supabase
    .from("admission_communication_reminders")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "PENDING");
  if (!reminders.error) {
    remindersDue = reminders.count ?? 0;
  }

  return {
    rulesEnabled: rulesEnabled.count ?? 0,
    rulesTotal: rulesTotal.count ?? 0,
    templatesActive: templatesActive.count ?? 0,
    channelsEnabled: channelsEnabled.count ?? 0,
    pendingJobs: pendingJobs.count ?? 0,
    failedJobsRecent: failedJobsRecent.count ?? 0,
    sentJobsRecent: sentJobsRecent.count ?? 0,
    remindersDue,
    emailProviderKind: resolveEmailProviderKind(),
    outboundConfigured: isOutboundEmailConfigured(),
    recentJobs: (recentJobsRes.data ?? []) as AdmissionCommunicationJob[],
  };
}
