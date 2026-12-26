import "server-only";

import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  classifyEmailCenterType,
  civilDateInTimeZone,
  EMAIL_CENTER_TYPE_KEYS,
  EMAIL_CENTER_TYPE_LABELS,
  emailCenterDeliveryNote,
  formatEmailCenterDateTime,
  resolveEmailCenterRecipient,
  resolveEmailCenterSubject,
  type EmailCenterTypeKey,
} from "@/lib/admissions/email-center/classify";
import {
  emailCenterDatePresetForResolve,
  type EmailCenterFilters,
  type EmailCenterOriginFilter,
} from "@/lib/admissions/email-center/filters";
import {
  attachTemplateToJob,
  buildTemplateMap,
  EMAIL_CENTER_JOBS_SELECT,
  EMAIL_CENTER_TEMPLATES_SELECT,
  uniqueTemplateIds,
  type EmailCenterTemplateRow,
} from "@/lib/admissions/email-center/job-query";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type { AdmissionCommunicationJob } from "@/types/admissions";
import { addCivilDays } from "@/lib/timetable/day-of-week";

type JobRow = AdmissionCommunicationJob & {
  template_code?: string | null;
  template_subject?: string | null;
  template_name?: string | null;
};

export type EmailCenterJobView = {
  id: string;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  createdAtLabel: string;
  sentAtLabel: string;
  recipient: string;
  subject: string;
  emailType: EmailCenterTypeKey;
  emailTypeLabel: string;
  origin: "AUTOMATIC" | "MANUAL" | "DIAGNOSTIC" | "REMINDER";
  originLabel: string;
  status: string;
  attemptCount: number;
  maxAttempts: number | null;
  providerMessageId: string | null;
  lastErrorCategory: string | null;
  lastErrorMessage: string | null;
  deliveryNote: string;
  templateCode: string | null;
  templateName: string | null;
  triggerSource: string;
  recipientType: string;
  leadId: string | null;
  applicationId: string | null;
  domainEventId: string | null;
};

export type EmailCenterAttemptView = {
  attemptNumber: number;
  result: string;
  providerMessageId: string | null;
  errorCategory: string | null;
  errorMessage: string | null;
  attemptedAt: string;
  attemptedAtLabel: string;
};

export type EmailCenterOverview = {
  timeZone: string;
  dateRangeLabel: string;
  sentToday: number;
  sentYesterday: number;
  failedToday: number;
  pendingNow: number;
  sentThisMonth: number;
  sentInPeriod: number;
  failedInPeriod: number;
  typeBreakdown: Array<{ key: EmailCenterTypeKey; label: string; count: number }>;
  dailyTrend: Array<{ date: string; sent: number; failed: number; pending: number }>;
  deliveryDisclaimer: string;
};

export type EmailCenterHistoryResult = {
  timeZone: string;
  dateRangeLabel: string;
  total: number;
  page: number;
  pageSize: number;
  rows: EmailCenterJobView[];
  detail: (EmailCenterJobView & { attempts: EmailCenterAttemptView[] }) | null;
};

export type EmailCenterReportResult = {
  timeZone: string;
  dateRangeLabel: string;
  generatedAtLabel: string;
  title: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, string | number>>;
  summary: Array<{ label: string; value: string | number }>;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function toJobView(job: JobRow, timeZone: string): EmailCenterJobView {
  const like = {
    trigger_source: job.trigger_source,
    recipient_type: job.recipient_type,
    custom_subject: job.custom_subject,
    variable_overrides: job.variable_overrides,
    template_code: job.template_code ?? null,
    template_subject: job.template_subject ?? null,
    template_name: job.template_name ?? null,
  };
  const emailType = classifyEmailCenterType(like);
  const origin =
    job.trigger_source === "MANUAL"
      ? "MANUAL"
      : job.trigger_source === "DIAGNOSTIC"
        ? "DIAGNOSTIC"
        : job.trigger_source === "REMINDER"
          ? "REMINDER"
          : "AUTOMATIC";
  return {
    id: job.id,
    createdAt: job.created_at,
    sentAt: job.sent_at,
    deliveredAt: job.delivered_at,
    createdAtLabel: formatEmailCenterDateTime(job.created_at, timeZone),
    sentAtLabel: formatEmailCenterDateTime(job.sent_at, timeZone),
    recipient: resolveEmailCenterRecipient(job),
    subject: resolveEmailCenterSubject(like),
    emailType,
    emailTypeLabel: EMAIL_CENTER_TYPE_LABELS[emailType],
    origin,
    originLabel:
      origin === "MANUAL"
        ? "Manual"
        : origin === "DIAGNOSTIC"
          ? "Diagnostic"
          : origin === "REMINDER"
            ? "Reminder"
            : "Automatic",
    status: job.status,
    attemptCount: job.attempt_count ?? 0,
    maxAttempts: job.max_attempts,
    providerMessageId: job.provider_message_id,
    lastErrorCategory: job.last_error_category,
    lastErrorMessage: job.last_error_message,
    deliveryNote: emailCenterDeliveryNote(job),
    templateCode: job.template_code ?? null,
    templateName: job.template_name ?? null,
    triggerSource: job.trigger_source,
    recipientType: job.recipient_type,
    leadId: job.lead_id,
    applicationId: job.application_id,
    domainEventId: job.domain_event_id,
  };
}

function matchesSearch(view: EmailCenterJobView, filters: EmailCenterFilters): boolean {
  if (filters.emailType !== "ALL" && view.emailType !== filters.emailType) return false;
  if (filters.origin !== "ALL") {
    if (filters.origin === "AUTOMATIC") {
      if (view.origin !== "AUTOMATIC" && view.origin !== "REMINDER") return false;
    } else if (view.origin !== filters.origin) {
      return false;
    }
  }
  const recipientQ = filters.recipientQuery.trim().toLowerCase();
  if (recipientQ && !view.recipient.toLowerCase().includes(recipientQ)) return false;
  const subjectQ = filters.subjectQuery.trim().toLowerCase();
  if (subjectQ && !view.subject.toLowerCase().includes(subjectQ)) return false;
  return true;
}

function matchesOriginRow(job: JobRow, origin: EmailCenterOriginFilter): boolean {
  if (origin === "ALL") return true;
  if (origin === "MANUAL") return job.trigger_source === "MANUAL";
  if (origin === "DIAGNOSTIC") return job.trigger_source === "DIAGNOSTIC";
  return job.trigger_source === "AUTOMATION" || job.trigger_source === "REMINDER";
}

type AuthSupabaseClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

function applyOriginSqlFilter<T extends { eq: (col: string, val: string) => T; in: (col: string, vals: string[]) => T }>(
  query: T,
  origin: EmailCenterOriginFilter | undefined,
): T {
  if (!origin || origin === "ALL") return query;
  if (origin === "MANUAL") return query.eq("trigger_source", "MANUAL");
  if (origin === "DIAGNOSTIC") return query.eq("trigger_source", "DIAGNOSTIC");
  return query.in("trigger_source", ["AUTOMATION", "REMINDER"]);
}

function isoWithinRange(
  iso: string | null | undefined,
  fromIso: string | null,
  toIso: string | null,
): boolean {
  if (!iso) return false;
  if (fromIso && iso < fromIso) return false;
  if (toIso && iso > toIso) return false;
  return true;
}

function rangeCoveredBy(
  inner: { fromIso: string | null; toIso: string | null },
  outer: { fromIso: string | null; toIso: string | null },
): boolean {
  if (outer.fromIso && (!inner.fromIso || inner.fromIso < outer.fromIso)) return false;
  if (outer.toIso && (!inner.toIso || inner.toIso > outer.toIso)) return false;
  return true;
}

async function resolveScope(filters: EmailCenterFilters) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const [supabase, zoneRaw] = await Promise.all([
    createAuthenticatedServerClient(),
    getInstitutionTimezone(institutionId),
  ]);
  const timeZone = zoneRaw?.trim() || "Asia/Kolkata";
  const range = resolveInstitutionDateRange({
    preset: emailCenterDatePresetForResolve(filters.datePreset),
    customFrom: filters.customFrom,
    customTo: filters.customTo,
    timeZone,
  });
  return { ctx, supabase, institutionId, timeZone, range };
}

async function countEmailJobs(input: {
  supabase: AuthSupabaseClient;
  institutionId: string;
  status?: string | string[];
  fromIso?: string | null;
  toIso?: string | null;
  dateField?: "created_at" | "sent_at";
}): Promise<number> {
  const field = input.dateField ?? "created_at";
  let query = input.supabase
    .from("admission_communication_jobs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", input.institutionId)
    .eq("channel", "EMAIL");
  if (Array.isArray(input.status)) {
    query = query.in("status", input.status);
  } else if (input.status) {
    query = query.eq("status", input.status);
  }
  if (input.fromIso) query = query.gte(field, input.fromIso);
  if (input.toIso) query = query.lte(field, input.toIso);
  const { count, error } = await query;
  if (error) {
    logger.error("email center count failed", {
      code: error.code,
      message: error.message?.slice(0, 180),
    });
    throw new AppError(
      "INTERNAL_ERROR",
      "Email counts could not be loaded. Please retry.",
    );
  }
  return count ?? 0;
}

async function loadTemplatesForJobs(
  supabase: AuthSupabaseClient,
  institutionId: string,
  jobs: AdmissionCommunicationJob[],
): Promise<Map<string, EmailCenterTemplateRow>> {
  const ids = uniqueTemplateIds(jobs);
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from("admission_communication_templates")
    .select(EMAIL_CENTER_TEMPLATES_SELECT)
    .eq("institution_id", institutionId)
    .in("id", ids);
  if (error) {
    // Subjects fall back to custom_subject / staff_subject / "Subject not stored".
    logger.warn("email center template enrich failed", { code: error.code });
    return new Map();
  }
  return buildTemplateMap((data ?? []) as EmailCenterTemplateRow[]);
}

function enrichJobsWithTemplates(
  jobs: AdmissionCommunicationJob[],
  templates: Map<string, EmailCenterTemplateRow>,
): JobRow[] {
  return jobs.map((job) => attachTemplateToJob(job, templates) as JobRow);
}

/**
 * List EMAIL jobs for the institution.
 * Uses select("*") (same proven path as Automation Operations) and joins
 * templates in a second query — never embeds templates on the jobs select.
 */
async function fetchEmailJobsInRange(input: {
  supabase: AuthSupabaseClient;
  institutionId: string;
  fromIso: string | null;
  toIso: string | null;
  status?: string;
  origin?: EmailCenterOriginFilter;
  limit?: number;
}): Promise<JobRow[]> {
  const pageSize = 1000;
  const maxRows = input.limit ?? 5000;
  const rows: AdmissionCommunicationJob[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    let query = input.supabase
      .from("admission_communication_jobs")
      .select(EMAIL_CENTER_JOBS_SELECT)
      .eq("institution_id", input.institutionId)
      .eq("channel", "EMAIL")
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (input.fromIso) query = query.gte("created_at", input.fromIso);
    if (input.toIso) query = query.lte("created_at", input.toIso);
    if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
    query = applyOriginSqlFilter(query, input.origin);
    const { data, error } = await query;
    if (error) {
      logger.error("email center list failed", {
        code: error.code,
        message: error.message?.slice(0, 180),
      });
      throw new AppError(
        "INTERNAL_ERROR",
        "Email history could not be loaded. Please retry. If this continues, contact support.",
      );
    }
    const batch = (data ?? []) as AdmissionCommunicationJob[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  const templates = await loadTemplatesForJobs(input.supabase, input.institutionId, rows);
  return enrichJobsWithTemplates(rows, templates);
}

function emptyTrend(days: number, timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  const today = `${y}-${m}-${d}`;
  const rebuilt: Array<{ date: string; sent: number; failed: number; pending: number }> = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    rebuilt.push({ date: addCivilDays(today, -i), sent: 0, failed: 0, pending: 0 });
  }
  return rebuilt;
}

const OVERVIEW_ROW_LIMIT = 5000;

/**
 * Overview metrics for Email Center. Institution-scoped. EMAIL channel only.
 * SENT = SMTP acceptance; inbox delivery only when delivered_at is present.
 */
export async function getEmailCenterOverview(filters: EmailCenterFilters): Promise<EmailCenterOverview> {
  const { supabase, institutionId, timeZone, range } = await resolveScope(filters);
  const today = resolveInstitutionDateRange({ preset: "TODAY", timeZone });
  const yesterday = resolveInstitutionDateRange({ preset: "YESTERDAY", timeZone });
  const thisMonth = resolveInstitutionDateRange({ preset: "THIS_MONTH", timeZone });
  const trendDays = filters.trendDays;
  const trendRange = resolveInstitutionDateRange({
    preset: trendDays === 30 ? "LAST_30_DAYS" : "LAST_7_DAYS",
    timeZone,
  });

  // Combine period + trend fetches into one bounded query whenever both windows
  // share a bounded start, avoiding duplicate multi-thousand-row scans.
  const canMergeRows = Boolean(range.fromIso && trendRange.fromIso);
  const mergedRange = canMergeRows
    ? {
        fromIso:
          range.fromIso! <= trendRange.fromIso! ? range.fromIso! : trendRange.fromIso!,
        toIso:
          range.toIso && trendRange.toIso
            ? range.toIso >= trendRange.toIso
              ? range.toIso
              : trendRange.toIso
            : null,
      }
    : null;

  const samePeriodAsToday =
    range.fromIso === today.fromIso && range.toIso === today.toIso;
  const samePeriodAsYesterday =
    range.fromIso === yesterday.fromIso && range.toIso === yesterday.toIso;
  const samePeriodAsThisMonth =
    range.fromIso === thisMonth.fromIso && range.toIso === thisMonth.toIso;

  const [
    sentToday,
    sentYesterday,
    pendingNow,
    sentThisMonth,
    sentInPeriodQuery,
    mergedRows,
    separatePeriodRows,
    separateTrendRows,
  ] = await Promise.all([
    countEmailJobs({
      supabase,
      institutionId,
      status: ["SENT", "DELIVERED", "READ"],
      fromIso: today.fromIso,
      toIso: today.toIso,
      dateField: "sent_at",
    }),
    countEmailJobs({
      supabase,
      institutionId,
      status: ["SENT", "DELIVERED", "READ"],
      fromIso: yesterday.fromIso,
      toIso: yesterday.toIso,
      dateField: "sent_at",
    }),
    countEmailJobs({ supabase, institutionId, status: ["PENDING", "PROCESSING"] }),
    countEmailJobs({
      supabase,
      institutionId,
      status: ["SENT", "DELIVERED", "READ"],
      fromIso: thisMonth.fromIso,
      toIso: thisMonth.toIso,
      dateField: "sent_at",
    }),
    samePeriodAsToday || samePeriodAsYesterday || samePeriodAsThisMonth
      ? Promise.resolve<number | null>(null)
      : countEmailJobs({
          supabase,
          institutionId,
          status: ["SENT", "DELIVERED", "READ"],
          fromIso: range.fromIso,
          toIso: range.toIso,
          dateField: "sent_at",
        }),
    mergedRange
      ? fetchEmailJobsInRange({
          supabase,
          institutionId,
          fromIso: mergedRange.fromIso,
          toIso: mergedRange.toIso,
          limit: OVERVIEW_ROW_LIMIT,
        })
      : Promise.resolve<JobRow[] | null>(null),
    mergedRange
      ? Promise.resolve<JobRow[] | null>(null)
      : fetchEmailJobsInRange({
          supabase,
          institutionId,
          fromIso: range.fromIso,
          toIso: range.toIso,
          limit: OVERVIEW_ROW_LIMIT,
        }),
    mergedRange
      ? Promise.resolve<JobRow[] | null>(null)
      : fetchEmailJobsInRange({
          supabase,
          institutionId,
          fromIso: trendRange.fromIso,
          toIso: trendRange.toIso,
          limit: OVERVIEW_ROW_LIMIT,
        }),
  ]);

  const periodRows = mergedRows
    ? mergedRows.filter((row) => isoWithinRange(row.created_at, range.fromIso, range.toIso))
    : (separatePeriodRows ?? []);
  const trendRows = mergedRows
    ? mergedRows.filter((row) =>
        isoWithinRange(row.created_at, trendRange.fromIso, trendRange.toIso),
      )
    : (separateTrendRows ?? []);

  const sentInPeriod = samePeriodAsToday
    ? sentToday
    : samePeriodAsYesterday
      ? sentYesterday
      : samePeriodAsThisMonth
        ? sentThisMonth
        : (sentInPeriodQuery ?? 0);

  // Derive failed counts from non-truncated fetched rows when covered; otherwise
  // fall back to exact DB counts so failed sends are never undercounted or hidden.
  const mergedNotTruncated = mergedRows !== null && mergedRows.length < OVERVIEW_ROW_LIMIT;
  const periodNotTruncated =
    mergedNotTruncated || (separatePeriodRows !== null && separatePeriodRows.length < OVERVIEW_ROW_LIMIT);
  const todayCoveredByMerged =
    mergedNotTruncated && mergedRange !== null && rangeCoveredBy(today, mergedRange);
  const todayCoveredByTrend =
    separateTrendRows !== null &&
    separateTrendRows.length < OVERVIEW_ROW_LIMIT &&
    rangeCoveredBy(today, trendRange);

  const [failedToday, failedInPeriod] = await Promise.all([
    todayCoveredByMerged
      ? Promise.resolve(
          mergedRows!.filter(
            (row) => row.status === "FAILED" && isoWithinRange(row.created_at, today.fromIso, today.toIso),
          ).length,
        )
      : todayCoveredByTrend
        ? Promise.resolve(
            separateTrendRows!.filter(
              (row) =>
                row.status === "FAILED" && isoWithinRange(row.created_at, today.fromIso, today.toIso),
            ).length,
          )
        : countEmailJobs({
            supabase,
            institutionId,
            status: "FAILED",
            fromIso: today.fromIso,
            toIso: today.toIso,
          }),
    periodNotTruncated
      ? Promise.resolve(periodRows.filter((row) => row.status === "FAILED").length)
      : countEmailJobs({
          supabase,
          institutionId,
          status: "FAILED",
          fromIso: range.fromIso,
          toIso: range.toIso,
        }),
  ]);

  const typeCounts = Object.fromEntries(EMAIL_CENTER_TYPE_KEYS.map((k) => [k, 0])) as Record<
    EmailCenterTypeKey,
    number
  >;
  for (const row of periodRows) {
    const view = toJobView(row, timeZone);
    typeCounts[view.emailType] += 1;
  }

  const dailyTrend = emptyTrend(trendDays, timeZone);
  const byDate = new Map(dailyTrend.map((d) => [d.date, d]));
  for (const row of trendRows) {
    const civil = civilDateInTimeZone(row.created_at, timeZone);
    const bucket = byDate.get(civil);
    if (!bucket) continue;
    if (row.status === "SENT" || row.status === "DELIVERED" || row.status === "READ") bucket.sent += 1;
    else if (row.status === "FAILED") bucket.failed += 1;
    else if (row.status === "PENDING" || row.status === "PROCESSING") bucket.pending += 1;
  }

  return {
    timeZone,
    dateRangeLabel: range.label,
    sentToday,
    sentYesterday,
    failedToday,
    pendingNow,
    sentThisMonth,
    sentInPeriod,
    failedInPeriod,
    typeBreakdown: EMAIL_CENTER_TYPE_KEYS.map((key) => ({
      key,
      label: EMAIL_CENTER_TYPE_LABELS[key],
      count: typeCounts[key],
    })),
    dailyTrend,
    deliveryDisclaimer:
      "Sent counts mean the SMTP provider accepted the message. Inbox delivery is shown only when independently recorded.",
  };
}

export async function getEmailCenterHistory(filters: EmailCenterFilters): Promise<EmailCenterHistoryResult> {
  const { supabase, institutionId, timeZone, range } = await resolveScope(filters);
  const start = (filters.page - 1) * filters.pageSize;
  const needsInMemoryFilter =
    filters.emailType !== "ALL" ||
    filters.recipientQuery.trim().length > 0 ||
    filters.subjectQuery.trim().length > 0;

  let total = 0;
  let pageRows: EmailCenterJobView[] = [];
  let loadedViewsForDetail: EmailCenterJobView[] = [];

  if (!needsInMemoryFilter) {
    // Direct SQL pagination: fetch only the requested page instead of scanning 5,000 rows.
    let query = supabase
      .from("admission_communication_jobs")
      .select(EMAIL_CENTER_JOBS_SELECT, { count: "exact" })
      .eq("institution_id", institutionId)
      .eq("channel", "EMAIL")
      .order("created_at", { ascending: false })
      .range(start, start + filters.pageSize - 1);
    if (range.fromIso) query = query.gte("created_at", range.fromIso);
    if (range.toIso) query = query.lte("created_at", range.toIso);
    if (filters.status && filters.status !== "ALL") query = query.eq("status", filters.status);
    query = applyOriginSqlFilter(query, filters.origin);
    const { data, count, error } = await query;
    if (error) {
      logger.error("email center paginated history failed", {
        code: error.code,
        message: error.message?.slice(0, 180),
      });
      throw new AppError(
        "INTERNAL_ERROR",
        "Email history could not be loaded. Please retry. If this continues, contact support.",
      );
    }
    const jobs = (data ?? []) as AdmissionCommunicationJob[];
    const templates = await loadTemplatesForJobs(supabase, institutionId, jobs);
    const enriched = enrichJobsWithTemplates(jobs, templates);
    pageRows = enriched.map((row) => toJobView(row, timeZone));
    loadedViewsForDetail = pageRows;
    total = count ?? pageRows.length;
  } else {
    const rows = await fetchEmailJobsInRange({
      supabase,
      institutionId,
      fromIso: range.fromIso,
      toIso: range.toIso,
      status: filters.status,
      origin: filters.origin,
      limit: OVERVIEW_ROW_LIMIT,
    });

    const views = rows
      .filter((row) => matchesOriginRow(row, filters.origin))
      .map((row) => toJobView(row, timeZone))
      .filter((view) => matchesSearch(view, filters));

    total = views.length;
    pageRows = views.slice(start, start + filters.pageSize);
    loadedViewsForDetail = views;
  }

  let detail: EmailCenterHistoryResult["detail"] = null;
  if (filters.jobId) {
    const match = loadedViewsForDetail.find((v) => v.id === filters.jobId) ?? null;
    if (!match) {
      // Job may be outside current filters — load by id with institution check.
      const { data, error } = await supabase
        .from("admission_communication_jobs")
        .select(EMAIL_CENTER_JOBS_SELECT)
        .eq("institution_id", institutionId)
        .eq("channel", "EMAIL")
        .eq("id", filters.jobId)
        .maybeSingle();
      if (error) {
        logger.error("email center detail failed", {
          code: error.code,
          message: error.message?.slice(0, 180),
        });
        throw new AppError(
          "INTERNAL_ERROR",
          "Email detail could not be loaded. Please retry.",
        );
      }
      if (data) {
        const templates = await loadTemplatesForJobs(supabase, institutionId, [
          data as AdmissionCommunicationJob,
        ]);
        const enriched = enrichJobsWithTemplates(
          [data as AdmissionCommunicationJob],
          templates,
        )[0];
        const view = toJobView(enriched, timeZone);
        detail = { ...view, attempts: await loadAttempts(supabase, view.id, timeZone) };
      }
    } else {
      detail = { ...match, attempts: await loadAttempts(supabase, match.id, timeZone) };
    }
  }

  return {
    timeZone,
    dateRangeLabel: range.label,
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    rows: pageRows,
    detail,
  };
}

async function loadAttempts(
  supabase: AuthSupabaseClient,
  jobId: string,
  timeZone: string,
): Promise<EmailCenterAttemptView[]> {
  const { data, error } = await supabase
    .from("admission_communication_attempts")
    .select("attempt_number, result, provider_message_id, error_category, error_summary, attempted_at")
    .eq("job_id", jobId)
    .order("attempt_number", { ascending: true });
  if (error) {
    // Attempts table may be restricted; fail soft for detail panel.
    logger.warn("email center attempts query failed", { code: error.code });
    return [];
  }
  return (data ?? []).map((row) => ({
    attemptNumber: Number(row.attempt_number ?? 0),
    result: String(row.result ?? ""),
    providerMessageId: (row.provider_message_id as string | null) ?? null,
    errorCategory: (row.error_category as string | null) ?? null,
    errorMessage: (row.error_summary as string | null) ?? null,
    attemptedAt: String(row.attempted_at ?? ""),
    attemptedAtLabel: formatEmailCenterDateTime(String(row.attempted_at ?? ""), timeZone),
  }));
}

export async function getEmailCenterReport(filters: EmailCenterFilters): Promise<EmailCenterReportResult> {
  const { supabase, institutionId, timeZone, range } = await resolveScope(filters);
  const rows = await fetchEmailJobsInRange({
    supabase,
    institutionId,
    fromIso: range.fromIso,
    toIso: range.toIso,
    status: filters.status,
    origin: filters.origin,
    limit: OVERVIEW_ROW_LIMIT,
  });
  const views = rows
    .filter((row) => matchesOriginRow(row, filters.origin))
    .map((row) => toJobView(row, timeZone))
    .filter((view) => matchesSearch(view, filters));

  const generatedAtLabel = formatDisplayDateTime(new Date(), { timeZone: "Asia/Kolkata" });

  if (filters.report === "type") {
    const counts = Object.fromEntries(EMAIL_CENTER_TYPE_KEYS.map((k) => [k, 0])) as Record<
      EmailCenterTypeKey,
      number
    >;
    for (const v of views) counts[v.emailType] += 1;
    return {
      timeZone,
      dateRangeLabel: range.label,
      generatedAtLabel,
      title: "Email Type Breakdown",
      columns: [
        { key: "type", label: "Email type" },
        { key: "count", label: "Jobs" },
      ],
      rows: EMAIL_CENTER_TYPE_KEYS.map((key) => ({
        type: EMAIL_CENTER_TYPE_LABELS[key],
        count: counts[key],
      })),
      summary: [
        { label: "Total jobs", value: views.length },
        { label: "Period", value: range.label },
      ],
    };
  }

  if (filters.report === "status") {
    const map = new Map<string, number>();
    for (const v of views) map.set(v.status, (map.get(v.status) ?? 0) + 1);
    const success = views.filter((v) => ["SENT", "DELIVERED", "READ"].includes(v.status)).length;
    const failed = views.filter((v) => v.status === "FAILED").length;
    return {
      timeZone,
      dateRangeLabel: range.label,
      generatedAtLabel,
      title: "Successful vs Failed Email Jobs",
      columns: [
        { key: "status", label: "Status" },
        { key: "count", label: "Jobs" },
      ],
      rows: [...map.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([status, count]) => ({ status, count })),
      summary: [
        { label: "Successful (SMTP accepted)", value: success },
        { label: "Failed", value: failed },
        { label: "Total jobs", value: views.length },
      ],
    };
  }

  if (filters.report === "origin") {
    const map = new Map<string, number>();
    for (const v of views) map.set(v.originLabel, (map.get(v.originLabel) ?? 0) + 1);
    return {
      timeZone,
      dateRangeLabel: range.label,
      generatedAtLabel,
      title: "Manual vs Automatic Emails",
      columns: [
        { key: "origin", label: "Origin" },
        { key: "count", label: "Jobs" },
      ],
      rows: [...map.entries()].map(([origin, count]) => ({ origin, count })),
      summary: [
        { label: "Total jobs", value: views.length },
        { label: "Period", value: range.label },
      ],
    };
  }

  if (filters.report === "history") {
    return {
      timeZone,
      dateRangeLabel: range.label,
      generatedAtLabel,
      title: "Date-Range Email History",
      columns: [
        { key: "createdAt", label: "Date / time (IST)" },
        { key: "recipient", label: "Recipient" },
        { key: "subject", label: "Subject" },
        { key: "emailType", label: "Email type" },
        { key: "origin", label: "Origin" },
        { key: "status", label: "Status" },
        { key: "attempts", label: "Attempts" },
        { key: "providerMessageId", label: "Provider message id" },
      ],
      rows: views.map((v) => ({
        createdAt: v.createdAtLabel,
        recipient: v.recipient,
        subject: v.subject,
        emailType: v.emailTypeLabel,
        origin: v.originLabel,
        status: v.status,
        attempts: v.attemptCount,
        providerMessageId: v.providerMessageId ?? "",
      })),
      summary: [
        { label: "Rows exported", value: views.length },
        { label: "Period", value: range.label },
      ],
    };
  }

  // daily
  const daily = new Map<string, { date: string; sent: number; failed: number; other: number }>();
  for (const v of views) {
    const date = civilDateInTimeZone(v.createdAt, timeZone);
    if (!date) continue;
    const bucket = daily.get(date) ?? { date, sent: 0, failed: 0, other: 0 };
    if (["SENT", "DELIVERED", "READ"].includes(v.status)) bucket.sent += 1;
    else if (v.status === "FAILED") bucket.failed += 1;
    else bucket.other += 1;
    daily.set(date, bucket);
  }
  const sorted = [...daily.values()].sort((a, b) => a.date.localeCompare(b.date));
  return {
    timeZone,
    dateRangeLabel: range.label,
    generatedAtLabel,
    title: "Daily Email Activity",
    columns: [
      { key: "date", label: "Date" },
      { key: "sent", label: "Sent (SMTP accepted)" },
      { key: "failed", label: "Failed" },
      { key: "other", label: "Other statuses" },
    ],
    rows: sorted,
    summary: [
      { label: "Days", value: sorted.length },
      { label: "Total jobs", value: views.length },
      { label: "Period", value: range.label },
    ],
  };
}
