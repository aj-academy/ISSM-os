import {
  EMAIL_CENTER_TYPE_KEYS,
  type EmailCenterTypeKey,
} from "@/lib/admissions/email-center/classify";
import type { InstitutionDatePreset } from "@/lib/admissions/institution-date-range";

export const EMAIL_CENTER_STATUS_FILTERS = [
  "ALL",
  "SENT",
  "FAILED",
  "PENDING",
  "CANCELLED",
  "PROCESSING",
  "SKIPPED",
] as const;

export type EmailCenterStatusFilter = (typeof EMAIL_CENTER_STATUS_FILTERS)[number];

export const EMAIL_CENTER_DATE_PRESETS = [
  "TODAY",
  "YESTERDAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "THIS_MONTH",
  "PREVIOUS_MONTH",
  "CUSTOM",
] as const;

export type EmailCenterDatePreset = (typeof EMAIL_CENTER_DATE_PRESETS)[number];

export const EMAIL_CENTER_ORIGIN_FILTERS = ["ALL", "AUTOMATIC", "MANUAL", "DIAGNOSTIC"] as const;
export type EmailCenterOriginFilter = (typeof EMAIL_CENTER_ORIGIN_FILTERS)[number];

export type EmailCenterFilters = {
  tab: "overview" | "history" | "reports";
  datePreset: EmailCenterDatePreset;
  customFrom: string | null;
  customTo: string | null;
  status: EmailCenterStatusFilter;
  emailType: EmailCenterTypeKey | "ALL";
  origin: EmailCenterOriginFilter;
  recipientQuery: string;
  subjectQuery: string;
  page: number;
  pageSize: number;
  jobId: string | null;
  report: "daily" | "type" | "status" | "origin" | "history";
  trendDays: 7 | 30;
};

const PAGE_SIZES = [25, 50, 100] as const;

function asEnum<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  if (value && (allowed as readonly string[]).includes(value)) return value as T;
  return fallback;
}

export function parseEmailCenterFilters(
  searchParams: URLSearchParams | Record<string, string | string[] | undefined>,
): EmailCenterFilters {
  const get = (key: string): string | null => {
    if (searchParams instanceof URLSearchParams) {
      const v = searchParams.get(key);
      return v?.trim() ? v.trim() : null;
    }
    const raw = searchParams[key];
    const v = Array.isArray(raw) ? raw[0] : raw;
    return v?.trim() ? v.trim() : null;
  };

  const pageRaw = Number(get("page") ?? "1");
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const sizeRaw = Number(get("pageSize") ?? "25");
  const pageSize = (PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : 25;
  const trendRaw = Number(get("trendDays") ?? "7");

  return {
    tab: asEnum(get("tab"), ["overview", "history", "reports"] as const, "overview"),
    datePreset: asEnum(get("datePreset"), EMAIL_CENTER_DATE_PRESETS, "LAST_30_DAYS"),
    customFrom: get("from"),
    customTo: get("to"),
    status: asEnum(get("status"), EMAIL_CENTER_STATUS_FILTERS, "ALL"),
    emailType: asEnum(get("emailType"), ["ALL", ...EMAIL_CENTER_TYPE_KEYS] as const, "ALL"),
    origin: asEnum(get("origin"), EMAIL_CENTER_ORIGIN_FILTERS, "ALL"),
    recipientQuery: get("recipient") ?? "",
    subjectQuery: get("subject") ?? "",
    page,
    pageSize,
    jobId: get("jobId"),
    report: asEnum(get("report"), ["daily", "type", "status", "origin", "history"] as const, "daily"),
    trendDays: trendRaw === 30 ? 30 : 7,
  };
}

export function emailCenterFiltersToParams(filters: EmailCenterFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.tab !== "overview") params.set("tab", filters.tab);
  if (filters.datePreset !== "LAST_30_DAYS") params.set("datePreset", filters.datePreset);
  if (filters.datePreset === "CUSTOM") {
    if (filters.customFrom) params.set("from", filters.customFrom);
    if (filters.customTo) params.set("to", filters.customTo);
  }
  if (filters.status !== "ALL") params.set("status", filters.status);
  if (filters.emailType !== "ALL") params.set("emailType", filters.emailType);
  if (filters.origin !== "ALL") params.set("origin", filters.origin);
  if (filters.recipientQuery) params.set("recipient", filters.recipientQuery);
  if (filters.subjectQuery) params.set("subject", filters.subjectQuery);
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.pageSize !== 25) params.set("pageSize", String(filters.pageSize));
  if (filters.jobId) params.set("jobId", filters.jobId);
  if (filters.tab === "reports" && filters.report !== "daily") params.set("report", filters.report);
  if (filters.trendDays === 30) params.set("trendDays", "30");
  return params;
}

export function emailCenterDatePresetForResolve(preset: EmailCenterDatePreset): InstitutionDatePreset {
  return preset;
}
