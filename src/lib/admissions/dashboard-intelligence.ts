/**
 * Pure Admissions Command Center intelligence helpers.
 * No DB access — unit-tested and shared by server aggregations + UI.
 *
 * Metric kinds:
 * - stock: current pipeline inventory (not date-windowed)
 * - period: activity whose event date falls in the selected range
 * - cohort: outcomes for a fixed starting population (not used for mixed stocks)
 */

import { formatDisplayDate } from "@/lib/datetime/display-format";
import { addCivilDays } from "@/lib/timetable/day-of-week";
import { utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";

function toConversionPercent(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(denominator) || denominator === 0 || !Number.isFinite(numerator)) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export type MetricKind = "stock" | "period" | "cohort";

export type AgingBucketKey = "0_2" | "3_7" | "8_plus";

export const AGING_BUCKET_ORDER: Array<{ key: AgingBucketKey; label: string }> = [
  { key: "0_2", label: "0–2 days" },
  { key: "3_7", label: "3–7 days" },
  { key: "8_plus", label: "8+ days" },
];

export type GrowthGranularity = "day" | "week" | "month";

export type GrowthTrendPoint = {
  key: string;
  label: string;
  newLeads: number;
  submittedApplications: number;
  confirmedAdmissions: number;
};

export type PeriodDelta = {
  current: number | null;
  previous: number | null;
  absoluteChange: number | null;
  percentChange: number | null;
  available: boolean;
};

export type StageAgingRow = {
  stageKey: string;
  stageLabel: string;
  pending: number;
  buckets: Record<AgingBucketKey, number>;
  href: string;
};

export type LeadRiskItem = {
  key: string;
  label: string;
  count: number;
  severity: "info" | "warning" | "urgent";
  hint: string;
  href: string;
};

/** Classify application age in whole days (floor). Negative → 0. */
export function agingBucketForDays(days: number): AgingBucketKey {
  const d = Number.isFinite(days) ? Math.max(0, Math.floor(days)) : 0;
  if (d <= 2) return "0_2";
  if (d <= 7) return "3_7";
  return "8_plus";
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, (to - from) / 86_400_000);
}

export function chooseGrowthGranularity(daySpan: number): GrowthGranularity {
  if (daySpan <= 14) return "day";
  if (daySpan <= 90) return "week";
  return "month";
}

/** Civil day count inclusive between YYYY-MM-DD bounds. */
export function civilDaySpan(fromCivil: string, toCivil: string): number {
  const from = Date.parse(`${fromCivil}T00:00:00Z`);
  const to = Date.parse(`${toCivil}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.floor((to - from) / 86_400_000) + 1;
}

/**
 * Shift a resolved civil window backward by the same length for prior-period
 * comparison. Returns null when the window cannot be determined.
 */
export function previousCivilWindow(input: {
  fromCivil: string;
  toCivil: string;
}): { fromCivil: string; toCivil: string } | null {
  const span = civilDaySpan(input.fromCivil, input.toCivil);
  if (span <= 0) return null;
  const prevTo = addCivilDays(input.fromCivil, -1);
  const prevFrom = addCivilDays(prevTo, -(span - 1));
  return { fromCivil: prevFrom, toCivil: prevTo };
}

export function computePeriodDelta(
  current: number | null | undefined,
  previous: number | null | undefined,
): PeriodDelta {
  if (current === null || current === undefined || !Number.isFinite(current)) {
    return {
      current: null,
      previous: null,
      absoluteChange: null,
      percentChange: null,
      available: false,
    };
  }
  if (previous === null || previous === undefined || !Number.isFinite(previous)) {
    return {
      current,
      previous: null,
      absoluteChange: null,
      percentChange: null,
      available: false,
    };
  }
  const absoluteChange = current - previous;
  const percentChange =
    previous === 0
      ? current === 0
        ? 0
        : null
      : Math.round(((current - previous) / previous) * 1000) / 10;
  return {
    current,
    previous,
    absoluteChange,
    percentChange,
    available: true,
  };
}

export function formatPeriodDelta(delta: PeriodDelta): string {
  if (!delta.available || delta.absoluteChange === null || delta.current === null) return "No prior period";
  const sign = delta.absoluteChange > 0 ? "+" : "";
  if (delta.percentChange === null) {
    return `${sign}${delta.absoluteChange} vs prior (prior was 0)`;
  }
  return `${sign}${delta.absoluteChange} · ${sign}${delta.percentChange}% vs prior`;
}

function bucketKeyForCivil(civil: string, granularity: GrowthGranularity): string {
  if (granularity === "day") return civil;
  if (granularity === "month") return civil.slice(0, 7);
  // ISO week starting Monday
  const [y, m, d] = civil.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() - day + 1);
  return utc.toISOString().slice(0, 10);
}

function labelForBucket(key: string, granularity: GrowthGranularity): string {
  if (granularity === "month") {
    const [y, m] = key.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  if (granularity === "week") {
    return `Week of ${formatDisplayDate(key)}`;
  }
  return formatDisplayDate(key);
}

/**
 * Build a filled multi-series growth trend from event timestamps.
 * Each series uses its own event date — never mix lead created_at with app dates.
 */
export function buildGrowthTrendSeries(input: {
  leadCreatedAts: string[];
  applicationEventAts: string[];
  confirmationAts: string[];
  fromCivil: string;
  toCivil: string;
  timeZone: string;
}): { granularity: GrowthGranularity; points: GrowthTrendPoint[] } {
  const span = civilDaySpan(input.fromCivil, input.toCivil);
  const granularity = chooseGrowthGranularity(Math.max(span, 1));
  const map = new Map<string, GrowthTrendPoint>();

  const ensure = (key: string) => {
    let point = map.get(key);
    if (!point) {
      point = {
        key,
        label: labelForBucket(key, granularity),
        newLeads: 0,
        submittedApplications: 0,
        confirmedAdmissions: 0,
      };
      map.set(key, point);
    }
    return point;
  };

  // Seed every bucket in range so charts show zeros.
  for (let civil = input.fromCivil; civil <= input.toCivil; civil = addCivilDays(civil, 1)) {
    ensure(bucketKeyForCivil(civil, granularity));
    if (civil === input.toCivil) break;
  }

  const inRange = (civil: string) => civil >= input.fromCivil && civil <= input.toCivil;

  const bump = (iso: string, field: keyof Pick<GrowthTrendPoint, "newLeads" | "submittedApplications" | "confirmedAdmissions">) => {
    const civil = utcIsoToCivilDateTime(iso, input.timeZone).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(civil) || !inRange(civil)) return;
    ensure(bucketKeyForCivil(civil, granularity))[field] += 1;
  };

  for (const iso of input.leadCreatedAts) bump(iso, "newLeads");
  for (const iso of input.applicationEventAts) bump(iso, "submittedApplications");
  for (const iso of input.confirmationAts) bump(iso, "confirmedAdmissions");

  const points = [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
  return { granularity, points };
}

export function buildStageAgingRows(input: {
  stages: Array<{
    stageKey: string;
    stageLabel: string;
    href: string;
    /** Days since documented aging clock for each pending application. */
    agesDays: number[];
  }>;
}): StageAgingRow[] {
  return input.stages.map((stage) => {
    const buckets: Record<AgingBucketKey, number> = { "0_2": 0, "3_7": 0, "8_plus": 0 };
    for (const days of stage.agesDays) {
      buckets[agingBucketForDays(days)] += 1;
    }
    return {
      stageKey: stage.stageKey,
      stageLabel: stage.stageLabel,
      pending: stage.agesDays.length,
      buckets,
      href: stage.href,
    };
  });
}

/** Stock ratio may exceed 100% when populations are not a closed cohort. */
export function stockRatioPercent(numerator: number, denominator: number): number | null {
  return toConversionPercent(numerator, denominator);
}

export function emptyGrowthTrend(): { granularity: GrowthGranularity; points: GrowthTrendPoint[] } {
  return { granularity: "day", points: [] };
}
