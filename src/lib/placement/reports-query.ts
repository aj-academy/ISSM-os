import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import type { PlacementReportFilters, PlacementReportRate } from "@/lib/placement/reports-types";
import {
  PLACEMENT_COMPANY_STATUSES,
  PLACEMENT_DRIVE_STATUSES,
  PLACEMENT_JOINING_STATUSES,
  PLACEMENT_OFFER_STATUSES,
  type PlacementCompanyStatus,
  type PlacementDriveStatus,
  type PlacementJoiningStatus,
  type PlacementOfferStatus,
} from "@/types/placement";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

function parseUuid(value: unknown): string | null {
  return typeof value === "string" && UUID_RE.test(value) ? value : null;
}

function parseIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  // Accept YYYY-MM-DD or full ISO; validate via Date parse.
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return trimmed;
}

/**
 * Safe rate helper. Zero/negative denominator → null (N/A).
 * Never returns NaN or Infinity.
 */
export function computePlacementRate(
  numerator: number,
  denominator: number,
): PlacementReportRate {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return Math.round((numerator / denominator) * 10000) / 100;
}

export function placementReportOffset(query: Pick<PlacementReportFilters, "page" | "pageSize">) {
  return (query.page - 1) * query.pageSize;
}

/**
 * Parse reporting filters. Never accepts institutionId from client.
 * Invalid enums normalize to ALL (Placement list-query convention).
 */
export function parsePlacementReportQuery(input: {
  dateFrom?: unknown;
  dateTo?: unknown;
  companyId?: unknown;
  driveId?: unknown;
  companyStatus?: unknown;
  driveStatus?: unknown;
  offerStatus?: unknown;
  joiningStatus?: unknown;
  search?: unknown;
  page?: unknown;
  pageSize?: unknown;
  /** Rejected if present — institution always from auth. */
  institutionId?: unknown;
}): PlacementReportFilters {
  if (input.institutionId !== undefined && input.institutionId !== null && input.institutionId !== "") {
    throw new Error("PLACEMENT_REPORT_INSTITUTION_CLIENT_FORBIDDEN");
  }

  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const search = typeof input.search === "string" ? input.search.trim() : "";

  const companyStatusRaw = typeof input.companyStatus === "string" ? input.companyStatus : "ALL";
  const companyStatus =
    companyStatusRaw === "ALL" ||
    (PLACEMENT_COMPANY_STATUSES as readonly string[]).includes(companyStatusRaw)
      ? (companyStatusRaw as PlacementCompanyStatus | "ALL")
      : "ALL";

  const driveStatusRaw = typeof input.driveStatus === "string" ? input.driveStatus : "ALL";
  const driveStatus =
    driveStatusRaw === "ALL" ||
    (PLACEMENT_DRIVE_STATUSES as readonly string[]).includes(driveStatusRaw)
      ? (driveStatusRaw as PlacementDriveStatus | "ALL")
      : "ALL";

  const offerStatusRaw = typeof input.offerStatus === "string" ? input.offerStatus : "ALL";
  const offerStatus =
    offerStatusRaw === "ALL" ||
    (PLACEMENT_OFFER_STATUSES as readonly string[]).includes(offerStatusRaw)
      ? (offerStatusRaw as PlacementOfferStatus | "ALL")
      : "ALL";

  const joiningStatusRaw = typeof input.joiningStatus === "string" ? input.joiningStatus : "ALL";
  const joiningStatus =
    joiningStatusRaw === "ALL" ||
    (PLACEMENT_JOINING_STATUSES as readonly string[]).includes(joiningStatusRaw)
      ? (joiningStatusRaw as PlacementJoiningStatus | "ALL")
      : "ALL";

  return {
    dateFrom: parseIsoDate(input.dateFrom),
    dateTo: parseIsoDate(input.dateTo),
    companyId: parseUuid(input.companyId),
    driveId: parseUuid(input.driveId),
    companyStatus,
    driveStatus,
    offerStatus,
    joiningStatus,
    search,
    page,
    pageSize,
  };
}

/** Drive date basis: drive_start_at, else created_at. */
export function resolveDriveReportDate(drive: {
  drive_start_at: string | null;
  created_at: string;
}): { value: string; basis: "drive_start_at" | "drive_created_at" } {
  if (drive.drive_start_at) {
    return { value: drive.drive_start_at, basis: "drive_start_at" };
  }
  return { value: drive.created_at, basis: "drive_created_at" };
}

export function isDateInRange(
  value: string | null | undefined,
  dateFrom: string | null,
  dateTo: string | null,
): boolean {
  if (!dateFrom && !dateTo) return true;
  if (!value) return false;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  if (dateFrom) {
    const fromMs = Date.parse(dateFrom);
    if (Number.isFinite(fromMs) && ms < fromMs) return false;
  }
  if (dateTo) {
    const toMs = Date.parse(dateTo);
    if (Number.isFinite(toMs) && ms > toMs) return false;
  }
  return true;
}

const CIVIL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict YYYY-MM-DD that is a real calendar date. */
export function isCivilDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = CIVIL_DATE_RE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function nextCivilDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

/**
 * Expand civil report dates into inclusive instant bounds. With a timezone, a day
 * spans local midnight to local midnight; without one it falls back to UTC days.
 */
export function civilDateRangeToInstants(
  range: { dateFrom: string | null; dateTo: string | null },
  toUtcIso: ((civil: string) => string) | null,
): { dateFrom: string | null; dateTo: string | null } {
  const startOf = (civil: string) =>
    toUtcIso ? toUtcIso(`${civil}T00:00`) : `${civil}T00:00:00.000Z`;
  const dateFrom = range.dateFrom && isCivilDate(range.dateFrom) ? startOf(range.dateFrom) : range.dateFrom;
  const dateTo =
    range.dateTo && isCivilDate(range.dateTo)
      ? new Date(Date.parse(startOf(nextCivilDate(range.dateTo))) - 1).toISOString()
      : range.dateTo;
  return { dateFrom, dateTo };
}

export function isReportDateRangeInverted(dateFrom: string | null, dateTo: string | null) {
  if (!dateFrom || !dateTo) return false;
  const fromMs = Date.parse(dateFrom);
  const toMs = Date.parse(dateTo);
  return Number.isFinite(fromMs) && Number.isFinite(toMs) && fromMs > toMs;
}

export function isOfferIssued(offer: { published_at: string | null | undefined }): boolean {
  return Boolean(offer.published_at);
}
