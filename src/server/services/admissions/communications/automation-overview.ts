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
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

/**
 * Read-only operational snapshot for Automation Overview.
 * Counts are institution-scoped. Does not invent delivery percentages.
 */
export async function getAutomationOverviewStatus(options?: {
  channel?: "EMAIL" | "WHATSAPP";
}): Promise<AutomationOverviewStatus> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const channel = options?.channel;

  let rulesEnabledQuery = supabase
    .from("admission_automation_rules")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("enabled", true);
  let rulesTotalQuery = supabase
    .from("admission_automation_rules")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId);
  let templatesActiveQuery = supabase
    .from("admission_communication_templates")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("active", true);
  let channelsEnabledQuery = supabase
    .from("admission_communication_channels")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("enabled", true);
  let pendingJobsQuery = supabase
    .from("admission_communication_jobs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "PENDING");
  let failedJobsQuery = supabase
    .from("admission_communication_jobs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "FAILED")
    .gte("created_at", since);
  let sentJobsQuery = supabase
    .from("admission_communication_jobs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "SENT")
    .gte("created_at", since);
  let recentJobsQuery = supabase
    .from("admission_communication_jobs")
    .select("id, channel, status, recipient_address_redacted, created_at, sent_at, last_error_message, trigger_source")
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false })
    .limit(8);
  if (channel) {
    rulesEnabledQuery = rulesEnabledQuery.eq("channel", channel);
    rulesTotalQuery = rulesTotalQuery.eq("channel", channel);
    templatesActiveQuery = templatesActiveQuery.eq("channel", channel);
    channelsEnabledQuery = channelsEnabledQuery.eq("channel", channel);
    pendingJobsQuery = pendingJobsQuery.eq("channel", channel);
    failedJobsQuery = failedJobsQuery.eq("channel", channel);
    sentJobsQuery = sentJobsQuery.eq("channel", channel);
    recentJobsQuery = recentJobsQuery.eq("channel", channel);
  }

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
    rulesEnabledQuery,
    rulesTotalQuery,
    templatesActiveQuery,
    channelsEnabledQuery,
    pendingJobsQuery,
    failedJobsQuery,
    sentJobsQuery,
    recentJobsQuery,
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
