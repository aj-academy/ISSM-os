import { z } from "zod";
import {
  ADMISSION_LEAD_STATUSES,
  type AdmissionLeadSource,
  type AdmissionLeadStatus,
} from "@/types/admissions";

/** Split CSV / array query values while preserving single-value URLs. */
export function splitFilterCsv(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input
      .flatMap((value) => (typeof value === "string" ? value.split(",") : []))
      .map((value) => value.trim())
      .filter(Boolean);
  }
  if (typeof input !== "string") return [];
  return input
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function parseLeadStatusFilter(input: unknown): {
  status: AdmissionLeadStatus | "ALL";
  statusValues: AdmissionLeadStatus[];
} {
  const parts = splitFilterCsv(input).filter((value) => value !== "ALL");
  const statusValues = parts.filter((value): value is AdmissionLeadStatus =>
    (ADMISSION_LEAD_STATUSES as readonly string[]).includes(value),
  );
  if (statusValues.length === 0) return { status: "ALL", statusValues: [] };
  if (statusValues.length === 1) return { status: statusValues[0], statusValues };
  return { status: statusValues[0], statusValues };
}

/** Canonical Lead Desk value for leads with no primary acquisition source. */
export const LEAD_SOURCE_UNASSIGNED_FILTER = "NONE";

export function isLeadSourceUnassignedFilter(value: string) {
  return (
    value === LEAD_SOURCE_UNASSIGNED_FILTER ||
    value === "UNASSIGNED" ||
    value === "UNASSIGNED_SOURCE"
  );
}

/**
 * Parse Lead Desk source filter values.
 * Keeps catalogue codes and legacy enum codes together — do not drop custom
 * catalogue codes when a known enum code is also selected.
 */
export function parseLeadSourceFilter(input: unknown): {
  source: AdmissionLeadSource | "ALL" | string;
  sourceValues: string[];
} {
  const parts = splitFilterCsv(input)
    .map((value) =>
      value
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "_")
        .replace(/^_|_$/g, ""),
    )
    .filter((value) => value && value !== "ALL");
  if (parts.length === 0) return { source: "ALL", sourceValues: [] };
  const sourceValues = Array.from(new Set(parts));
  return {
    source: sourceValues[0] as AdmissionLeadSource | string,
    sourceValues,
  };
}

export function parseUuidFilterList(input: unknown): {
  value: string;
  values: string[];
} {
  const parts = splitFilterCsv(input).filter(
    (value) => z.string().uuid().safeParse(value).success,
  );
  if (parts.length === 0) return { value: "", values: [] };
  return { value: parts[0], values: parts };
}

export function encodeFilterCsv(values: string[]): string {
  return values.filter(Boolean).join(",");
}
