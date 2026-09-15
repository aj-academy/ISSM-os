import { z } from "zod";
import { FACULTY_STATUSES, STUDENT_STATUSES } from "@/types/people";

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

export const studentInputSchema = z.object({
  registerNumber: trimmed(1, 40),
  fullName: trimmed(2, 160),
  officialEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid official email."),
  mobile: optionalTrimmed(20),
  status: z.enum(STUDENT_STATUSES).default("ACTIVE"),
});

export const facultyInputSchema = z.object({
  employeeId: trimmed(1, 40),
  fullName: trimmed(2, 160),
  officialEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid official email."),
  phone: optionalTrimmed(20),
  department: optionalTrimmed(80),
  designation: optionalTrimmed(80),
  status: z.enum(FACULTY_STATUSES).default("ACTIVE"),
});

export const studentStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(STUDENT_STATUSES),
});

export const facultyStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(FACULTY_STATUSES),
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
