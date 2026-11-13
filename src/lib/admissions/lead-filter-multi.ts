import { z } from "zod";
import {
  ADMISSION_LEAD_SOURCES,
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
  const known = parts.filter((value) =>
    (ADMISSION_LEAD_SOURCES as readonly string[]).includes(value),
  );
  const sourceValues = known.length > 0 ? known : parts;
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
