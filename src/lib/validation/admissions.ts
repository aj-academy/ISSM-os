import { z } from "zod";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import {
  ADMISSION_APPLICANT_STATUSES,
  ADMISSION_APPLICATION_STATUSES,
  ADMISSION_CYCLE_STATUSES,
  ADMISSION_INTAKE_STATUSES,
  ADMISSION_PROGRAM_OFFERING_STATUSES,
  ADMISSIONS_MEMBERSHIP_STATUSES,
  ADMISSIONS_STAFF_ROLES,
  normalizeAdmissionsCode,
  type AdmissionApplicationStatus,
  type AdmissionsListQuery,
  type AdmissionsMembershipStatus,
} from "@/types/admissions";

const MAX_SEARCH = 80;
const MAX_CODE = 40;
const MAX_NAME = 120;
const MAX_YEAR_LABEL = 40;
const MAX_PERSON_NAME = 80;
const MAX_EMAIL = 160;
const MAX_MOBILE = 20;

function requiredTrimmed(max: number, label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} is too long.`);
}

function optionalTrimmed(max: number) {
  return z
    .string()
    .optional()
    .nullable()
    .transform((value) => {
      const next = typeof value === "string" ? value.trim() : "";
      return next.length === 0 ? null : next;
    })
    .refine((value) => value === null || value.length <= max, `Must be at most ${max} characters.`);
}

const mobileSchema = z
  .string()
  .trim()
  .min(8, "Enter a valid mobile number.")
  .max(MAX_MOBILE, "Mobile number is too long.")
  .regex(/^[+]?[\d\s()-]{8,20}$/, "Enter a valid mobile number.");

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

export const admissionsMastersListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    status: z.unknown().optional(),
    cycleId: z.unknown().optional(),
    intakeId: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const status = typeof input.status === "string" && input.status.length > 0 ? input.status : "ALL";
    const cycleId =
      typeof input.cycleId === "string" && z.string().uuid().safeParse(input.cycleId).success
        ? input.cycleId
        : "";
    const intakeId =
      typeof input.intakeId === "string" && z.string().uuid().safeParse(input.intakeId).success
        ? input.intakeId
        : "";
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      status,
      cycleId,
      intakeId,
    };
  });

export const admissionCycleInputSchema = z
  .object({
    code: requiredTrimmed(MAX_CODE, "Code").transform(normalizeAdmissionsCode),
    name: requiredTrimmed(MAX_NAME, "Name"),
    academicYearLabel: requiredTrimmed(MAX_YEAR_LABEL, "Academic year"),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date is required."),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date is required."),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.startsOn > value.endsOn) {
      ctx.addIssue({
        code: "custom",
        path: ["endsOn"],
        message: "End date must be on or after the start date.",
      });
    }
  });

export const admissionCycleUpdateSchema = admissionCycleInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid cycle.") }).strict(),
);

export const admissionCycleStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid cycle."),
    status: z.enum(ADMISSION_CYCLE_STATUSES),
  })
  .strict();

export const admissionIntakeInputSchema = z
  .object({
    admissionCycleId: z.string().uuid("Select a valid cycle."),
    code: requiredTrimmed(MAX_CODE, "Code").transform(normalizeAdmissionsCode),
    name: requiredTrimmed(MAX_NAME, "Name"),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date is required."),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date is required."),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.startsOn > value.endsOn) {
      ctx.addIssue({
        code: "custom",
        path: ["endsOn"],
        message: "End date must be on or after the start date.",
      });
    }
  });

export const admissionIntakeUpdateSchema = admissionIntakeInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid intake.") }).strict(),
);

export const admissionIntakeStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid intake."),
    status: z.enum(ADMISSION_INTAKE_STATUSES),
  })
  .strict();

export const admissionProgramOfferingInputSchema = z
  .object({
    admissionIntakeId: z.string().uuid("Select a valid intake."),
    programmeId: z.string().uuid("Select a valid programme."),
    applicationOpensAt: z.string().min(1, "Opening time is required."),
    applicationClosesAt: z.string().min(1, "Closing time is required."),
    seatCapacity: z.coerce.number().int().positive("Seat capacity must be a positive integer."),
    waitlistCapacity: z.coerce.number().int().min(0, "Waitlist capacity cannot be negative."),
  })
  .strict()
  .superRefine((value, ctx) => {
    const opens = Date.parse(value.applicationOpensAt);
    const closes = Date.parse(value.applicationClosesAt);
    if (!Number.isFinite(opens)) {
      ctx.addIssue({
        code: "custom",
        path: ["applicationOpensAt"],
        message: "Opening time is invalid.",
      });
    }
    if (!Number.isFinite(closes)) {
      ctx.addIssue({
        code: "custom",
        path: ["applicationClosesAt"],
        message: "Closing time is invalid.",
      });
    }
    if (Number.isFinite(opens) && Number.isFinite(closes) && opens >= closes) {
      ctx.addIssue({
        code: "custom",
        path: ["applicationClosesAt"],
        message: "Application close time must be after the open time.",
      });
    }
  });

export const admissionProgramOfferingUpdateSchema = admissionProgramOfferingInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid programme offering.") }).strict(),
);

export const admissionProgramOfferingStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid programme offering."),
    status: z.enum(ADMISSION_PROGRAM_OFFERING_STATUSES),
  })
  .strict();

export const admissionApplicantInputSchema = z
  .object({
    firstName: requiredTrimmed(MAX_PERSON_NAME, "First name"),
    middleName: optionalTrimmed(MAX_PERSON_NAME),
    lastName: requiredTrimmed(MAX_PERSON_NAME, "Last name"),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, "Email is required.")
      .max(MAX_EMAIL, "Email is too long.")
      .email("Enter a valid email address."),
    mobile: mobileSchema,
    alternateMobile: optionalTrimmed(MAX_MOBILE).refine(
      (value) => value === null || /^[+]?[\d\s()-]{8,20}$/.test(value),
      "Enter a valid alternate mobile number.",
    ),
    dateOfBirth: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = typeof value === "string" ? value.trim() : "";
        return next.length === 0 ? null : next;
      })
      .refine(
        (value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value),
        "Enter a valid date of birth.",
      ),
  })
  .strict();

export const admissionApplicantUpdateSchema = admissionApplicantInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid applicant.") }).strict(),
);

export const admissionApplicantStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid applicant."),
    status: z.enum(ADMISSION_APPLICANT_STATUSES),
  })
  .strict();

export const admissionApplicantSearchSchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    status: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const status =
      typeof input.status === "string" &&
      (ADMISSION_APPLICANT_STATUSES as readonly string[]).includes(input.status)
        ? input.status
        : input.status === "ALL"
          ? "ALL"
          : "ACTIVE";
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      status,
    };
  });

export const admissionApplicationCreateSchema = z
  .object({
    applicantId: z.string().uuid("Select a valid applicant."),
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
  })
  .strict();

export const admissionApplicationDraftUpdateSchema = z
  .object({
    id: z.string().uuid("Select a valid application."),
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
  })
  .strict();

export const admissionApplicationIdSchema = z
  .object({
    id: z.string().uuid("Select a valid application."),
  })
  .strict();

export const admissionsApplicationsListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    status: z.unknown().optional(),
    cycleId: z.unknown().optional(),
    intakeId: z.unknown().optional(),
    programmeId: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const status =
      typeof input.status === "string" &&
      (ADMISSION_APPLICATION_STATUSES as readonly string[]).includes(input.status)
        ? (input.status as AdmissionApplicationStatus)
        : "ALL";
    const cycleId =
      typeof input.cycleId === "string" && z.string().uuid().safeParse(input.cycleId).success
        ? input.cycleId
        : "";
    const intakeId =
      typeof input.intakeId === "string" && z.string().uuid().safeParse(input.intakeId).success
        ? input.intakeId
        : "";
    const programmeId =
      typeof input.programmeId === "string" && z.string().uuid().safeParse(input.programmeId).success
        ? input.programmeId
        : "";
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      status: status as AdmissionApplicationStatus | "ALL",
      cycleId,
      intakeId,
      programmeId,
    };
  });
