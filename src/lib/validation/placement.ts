import { z } from "zod";
import { PLACEMENT_COMPANY_STATUSES } from "@/types/placement";

const trimmed = (min: number, max: number) =>
  z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length >= min, `Must be at least ${min} characters.`)
    .refine((value) => value.length <= max, `Must be at most ${max} characters.`);

const optionalTrimmed = (max: number) =>
  z
    .string()
    .optional()
    .nullable()
    .transform((value) => {
      const next = value?.trim() ?? "";
      return next.length === 0 ? null : next;
    })
    .refine((value) => value === null || value.length <= max, `Must be at most ${max} characters.`);

const companyCode = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .refine((value) => value.length >= 2, "Must be at least 2 characters.")
  .refine((value) => value.length <= 32, "Must be at most 32 characters.")
  .refine(
    (value) => /^[A-Z0-9][A-Z0-9._-]*$/.test(value),
    "Use letters, numbers, dots, hyphens, or underscores. Do not start with punctuation.",
  );

const optionalEmail = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim().toLowerCase() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => value === null || value.length <= 160, "Must be at most 160 characters.")
  .refine(
    (value) => value === null || z.string().email().safeParse(value).success,
    "Enter a valid email.",
  );

const optionalWebsite = optionalTrimmed(300)
  .refine(
    (value) => value === null || /^https?:\/\//i.test(value),
    "Enter a valid website URL starting with http:// or https://.",
  )
  .refine((value) => {
    if (value === null) return true;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "Enter a valid website URL.");

export const companyInputSchema = z.object({
  companyCode,
  companyName: trimmed(2, 160),
  industry: optionalTrimmed(80),
  website: optionalWebsite,
  status: z.enum(PLACEMENT_COMPANY_STATUSES).default("ACTIVE"),
  contactPersonName: optionalTrimmed(160),
  contactPersonEmail: optionalEmail,
  contactPersonMobile: optionalTrimmed(20),
  internalNotes: optionalTrimmed(2000),
});

export const companyStatusSchema = z.object({
  id: z.string().uuid("Select a valid company."),
  status: z.enum(PLACEMENT_COMPANY_STATUSES),
});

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
