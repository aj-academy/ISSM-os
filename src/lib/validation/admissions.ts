import { z } from "zod";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import {
  ADMISSIONS_MEMBERSHIP_STATUSES,
  ADMISSIONS_STAFF_ROLES,
  type AdmissionsListQuery,
  type AdmissionsMembershipStatus,
} from "@/types/admissions";

const MAX_SEARCH = 80;

export const admissionsRoleAssignSchema = z
  .object({
    userId: z.string().uuid("Select a valid user."),
    roleCode: z.enum(ADMISSIONS_STAFF_ROLES),
  })
  .strict();

export const admissionsRoleUpdateSchema = z
  .object({
    id: z.string().uuid("Select a valid membership."),
    roleCode: z.enum(ADMISSIONS_STAFF_ROLES),
  })
  .strict();

export const admissionsMembershipStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid membership."),
    status: z.enum(ADMISSIONS_MEMBERSHIP_STATUSES),
  })
  .strict();

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export const admissionsListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    status: z.unknown().optional(),
  })
  .transform((input): AdmissionsListQuery => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const search = rawSearch.slice(0, MAX_SEARCH);
    const allowed: Array<AdmissionsMembershipStatus | "ALL"> = [
      "ALL",
      ...ADMISSIONS_MEMBERSHIP_STATUSES,
    ];
    const status = allowed.includes(input.status as AdmissionsMembershipStatus | "ALL")
      ? (input.status as AdmissionsMembershipStatus | "ALL")
      : "ACTIVE";
    return { page, pageSize, search, status };
  });

export const admissionsUserSearchSchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    return { page, pageSize, search: rawSearch.slice(0, MAX_SEARCH) };
  });

export function admissionsListOffset(query: { page: number; pageSize: number }) {
  return (query.page - 1) * query.pageSize;
}

export function zodFieldErrors(error: z.ZodError) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
