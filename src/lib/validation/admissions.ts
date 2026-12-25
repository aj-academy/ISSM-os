import { z } from "zod";
import {
  ADMISSION_DISCUSSION_INTEREST_LEVELS,
  canonicalDiscussionInterest,
  isCanonicalDiscussionInterest,
} from "@/lib/admissions/discussion-notes";
import { isSafeHttpsMeetingUrl } from "@/lib/admissions/meeting-url";
import { ADMISSION_DATE_RANGE_PRESETS } from "@/lib/admissions/date-range-presets";
import {
  encodeFilterCsv,
  parseLeadSourceFilter,
  parseLeadStatusFilter,
  parseUuidFilterList,
} from "@/lib/admissions/lead-filter-multi";
import {
  LEAD_DESK_DEFAULT_PAGE_SIZE,
  LEAD_DESK_PAGE_SIZES,
  parseLeadDeskSortParam,
} from "@/lib/admissions/lead-desk-table";
import {
  ADMISSION_LEAD_DELETE_MAX_SELECTION,
  admissionLeadDeleteSelectionLimitMessage,
} from "@/lib/admissions/lead-deletion-limits";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import {
  ADMISSION_APPLICANT_STATUSES,
  ADMISSION_APPLICATION_DOCUMENT_STATUSES,
  ADMISSION_APPLICATION_STATUSES,
  ADMISSION_ASSESSMENT_DEFINITION_STATUSES,
  ADMISSION_ASSESSMENT_MODES,
  ADMISSION_ASSESSMENT_TYPES,
  ADMISSION_CYCLE_STATUSES,
  ADMISSION_DEFAULT_ALLOWED_MIME_TYPES,
  ADMISSION_DOCUMENT_CATEGORIES,
  ADMISSION_DOCUMENT_REQUIREMENT_LEVELS,
  ADMISSION_DOCUMENT_REQUIREMENT_STATUSES,
  ADMISSION_DOCUMENT_TYPE_STATUSES,
  ADMISSION_ELIGIBILITY_REVIEW_STATUSES,
  ADMISSION_ELIGIBILITY_RULE_CATEGORIES,
  ADMISSION_ELIGIBILITY_RULE_RESULT_STATUSES,
  ADMISSION_ELIGIBILITY_RULE_STATUSES,
  ADMISSION_INTAKE_STATUSES,
  ADMISSION_INTERVIEW_FINAL_RECOMMENDATIONS,
  ADMISSION_INTERVIEW_MODES,
  ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS,
  ADMISSION_INTERVIEW_TYPES,
  ADMISSION_OFFER_STATUSES,
  ADMISSION_SELECTION_DECISIONS,
  ADMISSION_LEAD_ASSIGNMENT_FALLBACK_MODES,
  ADMISSION_LEAD_ASSIGNMENT_MODES,
  ADMISSION_LEAD_ASSIGNMENT_PROGRAMME_RULE_STATUSES,
  ADMISSION_CRM_TASK_STATUSES,
  ADMISSION_LEAD_CALL_OUTCOMES,
  ADMISSION_LEAD_FOLLOWUP_DUE_FILTERS,
  ADMISSION_LEAD_FOLLOWUP_TYPES,
  ADMISSION_LEAD_SOURCES,
  ADMISSION_LEAD_STATUSES,
  ADMISSION_WORK_QUEUE_ACTIVITY_TYPES,
  ADMISSION_WORK_QUEUE_BUCKETS,
  ADMISSION_WORK_QUEUE_SCOPES,
  ADMISSION_PROGRAM_ASSESSMENT_LEVELS,
  ADMISSION_PROGRAM_ASSESSMENT_STATUSES,
  ADMISSION_PROGRAM_OFFERING_STATUSES,
  ADMISSIONS_MEMBERSHIP_STATUSES,
  ADMISSIONS_PROVISIONABLE_STAFF_ROLES,
  ADMISSIONS_STAFF_ROLES,
  normalizeAdmissionsCode,
  type AdmissionApplicationStatus,
  type AdmissionLeadCallOutcome,
  type AdmissionLeadFollowupDueFilter,
  type AdmissionLeadSource,
  type AdmissionLeadStatus,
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

/** Missing keys stay absent so a partial form does not clear a stored column. */
function absentOrTrimmed(max: number) {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      const next = typeof value === "string" ? value.trim() : "";
      return next.length === 0 ? null : next;
    })
    .refine(
      (value) => value === undefined || value === null || value.length <= max,
      `Must be at most ${max} characters.`,
    );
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

export const admissionsStaffRemoveSchema = z
  .object({
    id: z.string().uuid("Select a valid membership."),
    reassignToUserId: z
      .string()
      .uuid("Select a valid staff member.")
      .optional()
      .nullable()
      .transform((value) => value || null),
  })
  .strict();

export const admissionsStaffActiveWorkSchema = z
  .object({
    id: z.string().uuid("Select a valid membership."),
  })
  .strict();

export const admissionsStaffInviteSchema = z
  .object({
    fullName: requiredTrimmed(MAX_PERSON_NAME, "Full name"),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Enter a valid email address.")
      .max(MAX_EMAIL, "Email is too long."),
    phone: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = typeof value === "string" ? value.trim() : "";
        return next.length === 0 ? null : next;
      })
      .refine(
        (value) => value === null || mobileSchema.safeParse(value).success,
        "Enter a valid mobile number.",
      ),
    roleCode: z.enum(ADMISSIONS_PROVISIONABLE_STAFF_ROLES),
    verifiedIdentity: z.literal("yes").optional(),
    /** Orphan recovery — resume from a previously provisioned Auth user id. */
    existingUserId: z.string().uuid().optional().nullable(),
  })
  .strict();

export const admissionsStaffPasswordResetSchema = z
  .object({
    membershipId: z.string().uuid("Select a valid membership."),
  })
  .strict();

export const admissionsStaffHistorySchema = z
  .object({
    membershipId: z.string().uuid("Select a valid membership."),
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
    startsOn: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid start date format."), z.null(), z.literal("")])
      .optional()
      .transform((val) => (val ? val : null)),
    endsOn: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid end date format."), z.null(), z.literal("")])
      .optional()
      .transform((val) => (val ? val : null)),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.startsOn && value.endsOn && value.startsOn > value.endsOn) {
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
    startsOn: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid start date format."), z.null(), z.literal("")])
      .optional()
      .transform((val) => (val ? val : null)),
    endsOn: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid end date format."), z.null(), z.literal("")])
      .optional()
      .transform((val) => (val ? val : null)),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.startsOn && value.endsOn && value.startsOn > value.endsOn) {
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
    applicationOpensAt: z
      .union([z.string(), z.null(), z.literal("")])
      .optional()
      .transform((val) => (val && typeof val === "string" && val.trim().length > 0 ? val.trim() : null)),
    applicationClosesAt: z
      .union([z.string(), z.null(), z.literal("")])
      .optional()
      .transform((val) => (val && typeof val === "string" && val.trim().length > 0 ? val.trim() : null)),
    seatCapacity: z
      .preprocess(
        (val) => (val === "" || val === null || val === undefined ? null : Number(val)),
        z.number().int().positive("Seat capacity must be a positive integer.").nullable().optional(),
      )
      .transform((val) => (typeof val === "number" ? val : null)),
    waitlistCapacity: z
      .preprocess(
        (val) => (val === "" || val === null || val === undefined ? null : Number(val)),
        z.number().int().min(0, "Waitlist capacity cannot be negative.").nullable().optional(),
      )
      .transform((val) => (typeof val === "number" ? val : null)),
  })
  .strict()
  .superRefine((value, ctx) => {
    const opens = value.applicationOpensAt ? Date.parse(value.applicationOpensAt) : null;
    const closes = value.applicationClosesAt ? Date.parse(value.applicationClosesAt) : null;
    if (value.applicationOpensAt && (opens === null || !Number.isFinite(opens))) {
      ctx.addIssue({
        code: "custom",
        path: ["applicationOpensAt"],
        message: "Opening time is invalid.",
      });
    }
    if (value.applicationClosesAt && (closes === null || !Number.isFinite(closes))) {
      ctx.addIssue({
        code: "custom",
        path: ["applicationClosesAt"],
        message: "Closing time is invalid.",
      });
    }
    if (opens !== null && closes !== null && Number.isFinite(opens) && Number.isFinite(closes) && opens >= closes) {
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
    awardingUniversityId: z.string().uuid("Select a valid awarding university.").optional().nullable(),
  })
  .strict();

export const admissionApplicationDraftUpdateSchema = z
  .object({
    id: z.string().uuid("Select a valid application."),
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    awardingUniversityId: z.string().uuid("Select a valid awarding university.").optional().nullable(),
  })
  .strict();

export const admissionAwardingUniversityUpsertSchema = z
  .object({
    id: z.string().uuid().optional(),
    code: z.string().trim().min(1, "Code is required.").max(64),
    name: z.string().trim().min(1, "Name is required.").max(200),
    country: z.string().trim().max(100).optional().nullable(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional().default("ACTIVE"),
  })
  .strict();

export const admissionOfferingUniversityUpsertSchema = z
  .object({
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    awardingUniversityId: z.string().uuid("Select a valid awarding university."),
    seatCapacity: z.coerce.number().int().positive().optional().nullable(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional().default("ACTIVE"),
  })
  .strict();

export const admissionApplicationAwardingUniversitySchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    awardingUniversityId: z.string().uuid("Select a valid awarding university."),
    reason: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const academicsEditConfirmedAwardingUniversitySchema = z
  .object({
    confirmationId: z.string().uuid("Select a valid confirmation."),
    awardingUniversityId: z.string().uuid("Select a valid awarding university."),
    reason: z
      .string()
      .trim()
      .min(10, "Provide at least 10 characters explaining this change."),
    clientRequestId: z.string().trim().max(80).optional().nullable(),
  })
  .strict();

export const admissionApplicationIdSchema = z
  .object({
    id: z.string().uuid("Select a valid application."),
  })
  .strict();

export const admissionApplicationOwnerAssignSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    assigneeUserId: z.string().uuid("Select a valid assignee."),
    reason: requiredTrimmed(1000, "Reason"),
  })
  .strict();

const BUSINESS_ROUND_QUERY_VALUES = [
  "APPLICATION",
  "PRE_SCREENING",
  "ROUND_1_MET",
  "ROUND_2_INTERVIEW",
  "ROUND_3_COUNSELLING",
  "ROUND_4_FEES",
  "ROUND_5_CONFIRMATION",
  "CONFIRMED",
  "HANDOVER",
] as const;

export const admissionsApplicationsListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    status: z.unknown().optional(),
    cycleId: z.unknown().optional(),
    intakeId: z.unknown().optional(),
    programmeId: z.unknown().optional(),
    offeringId: z.unknown().optional(),
    awardingUniversityId: z.unknown().optional(),
    businessRound: z.unknown().optional(),
    reachedRound: z.unknown().optional(),
    roundStatus: z.unknown().optional(),
    submittedFrom: z.unknown().optional(),
    submittedTo: z.unknown().optional(),
  })
  .strict()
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
    const offeringId =
      typeof input.offeringId === "string" && z.string().uuid().safeParse(input.offeringId).success
        ? input.offeringId
        : "";
    const awardingRaw =
      typeof input.awardingUniversityId === "string" ? input.awardingUniversityId.trim() : "";
    const awardingUniversityId =
      awardingRaw === "NONE"
        ? "NONE"
        : z.string().uuid().safeParse(awardingRaw).success
          ? awardingRaw
          : "";
    const businessRoundRaw =
      typeof input.businessRound === "string" ? input.businessRound.trim().toUpperCase() : "";
    const businessRound =
      businessRoundRaw &&
      (BUSINESS_ROUND_QUERY_VALUES as readonly string[]).includes(businessRoundRaw)
        ? businessRoundRaw
        : "ALL";
    const reachedRoundRaw =
      typeof input.reachedRound === "string" ? input.reachedRound.trim().toUpperCase() : "";
    const reachedRound =
      reachedRoundRaw &&
      (BUSINESS_ROUND_QUERY_VALUES as readonly string[]).includes(reachedRoundRaw)
        ? reachedRoundRaw
        : "ALL";
    const roundStatusRaw =
      typeof input.roundStatus === "string" ? input.roundStatus.trim() : "";
    const roundStatus =
      roundStatusRaw &&
      [
        "Pending",
        "Scheduled",
        "In progress",
        "Completed",
        "Hold",
        "Waitlisted",
        "Rejected",
        "Cancelled",
        "Not required",
        "Not eligible",
        "Failed",
        "Declined",
        "Blocked",
      ].includes(roundStatusRaw)
        ? roundStatusRaw
        : "ALL";
    const submittedFrom =
      typeof input.submittedFrom === "string" && input.submittedFrom.trim()
        ? input.submittedFrom.trim()
        : "";
    const submittedTo =
      typeof input.submittedTo === "string" && input.submittedTo.trim()
        ? input.submittedTo.trim()
        : "";
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      status: status as AdmissionApplicationStatus | "ALL",
      cycleId,
      intakeId,
      programmeId,
      offeringId,
      awardingUniversityId,
      businessRound: businessRound as string,
      reachedRound: reachedRound as string,
      roundStatus: roundStatus as string,
      submittedFrom,
      submittedTo,
    };
  });

const optionalEmailSchema = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = typeof value === "string" ? value.trim().toLowerCase() : "";
    return next.length === 0 ? null : next;
  })
  .refine(
    (value) => value === null || z.string().email().safeParse(value).success,
    "Enter a valid email address.",
  );

const optionalUuid = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = typeof value === "string" ? value.trim() : "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => value === null || z.string().uuid().safeParse(value).success, "Select a valid option.");

const optionalDateTime = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = typeof value === "string" ? value.trim() : "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => value === null || Number.isFinite(Date.parse(value)), "Enter a valid date and time.");

export const admissionLeadInputSchema = z
  .object({
    firstName: requiredTrimmed(MAX_PERSON_NAME, "First name"),
    middleName: optionalTrimmed(MAX_PERSON_NAME),
    /** Optional on manual create; blank becomes "-" (same sentinel as bulk import). */
    lastName: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = typeof value === "string" ? value.trim() : "";
        return next.length === 0 ? "-" : next;
      })
      .refine((value) => value.length <= MAX_PERSON_NAME, "Last name is too long."),
    email: optionalEmailSchema,
    mobile: mobileSchema,
    alternateMobile: optionalTrimmed(MAX_MOBILE).refine(
      (value) => value === null || /^[+]?[\d\s()-]{8,20}$/.test(value),
      "Enter a valid alternate mobile number.",
    ),
    programmeId: optionalUuid,
    admissionProgramOfferingId: optionalUuid,
    /** Catalogue source code (seeded enum codes or institution vendor codes). */
    source: z
      .string()
      .trim()
      .min(1, "Source is required.")
      .max(64, "Source code is too long.")
      .transform((value) =>
        value
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "_")
          .replace(/^_|_$/g, ""),
      )
      .refine((value) => value.length > 0, "Source is required."),
    enquirySummary: optionalTrimmed(1000),
    /** Prior / feeder college name (optional free text). */
    collegeName: optionalTrimmed(160),
    /** Prior college degree / department / qualification (optional free text). */
    collegeDegree: optionalTrimmed(80),
    assignedToUserId: optionalUuid,
    nextFollowUpAt: optionalDateTime,
  })
  .strict();

export const admissionLeadUpdateSchema = admissionLeadInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid lead.") }).strict(),
);

/** Lead Details edit — contact and academic fields only. Assignment, source, and status stay on dedicated workflows. */
export const admissionLeadDetailsUpdateSchema = z
  .object({
    id: z.string().uuid("Select a valid lead."),
    firstName: requiredTrimmed(MAX_PERSON_NAME, "First name"),
    lastName: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = typeof value === "string" ? value.trim() : "";
        return next.length === 0 ? "-" : next;
      })
      .refine((value) => value.length <= MAX_PERSON_NAME, "Last name is too long."),
    email: optionalEmailSchema,
    mobile: mobileSchema,
    alternateMobile: optionalTrimmed(MAX_MOBILE).refine(
      (value) => value === null || /^[+]?[\d\s()-]{8,20}$/.test(value),
      "Enter a valid alternate mobile number.",
    ),
    programmeId: optionalUuid,
    admissionProgramOfferingId: optionalUuid,
    collegeName: optionalTrimmed(160),
    collegeDegree: optionalTrimmed(80),
  })
  .strict();

export const admissionLeadStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid lead."),
    status: z.enum(ADMISSION_LEAD_STATUSES),
  })
  .strict();

export const admissionLeadAssignSchema = z
  .object({
    id: z.string().uuid("Select a valid lead."),
    assignedToUserId: optionalUuid,
    /** Optional on first assignment; required by service logic when reassigning an owned lead. */
    reason: optionalTrimmed(1000),
    adminRemarks: optionalTrimmed(2000),
    expectedActorUserId: optionalUuid,
  })
  .strict();

export const admissionLeadFollowupInputSchema = z
  .object({
    leadId: z.string().uuid("Select a valid lead."),
    followUpType: z.enum(ADMISSION_LEAD_FOLLOWUP_TYPES),
    summary: requiredTrimmed(1000, "Summary"),
    outcome: optionalTrimmed(500),
    occurredAt: optionalDateTime,
    nextFollowUpAt: optionalDateTime,
    clientRequestId: optionalTrimmed(128),
  })
  .strict();

export const admissionLeadNoteSchema = z
  .object({
    leadId: z.string().uuid("Select a valid lead."),
    note: requiredTrimmed(2000, "Note"),
    isInternalNote: z.boolean().optional().default(true),
    clientRequestId: optionalTrimmed(128),
  })
  .strict();

export const admissionLeadConvertSchema = z
  .object({
    leadId: z.string().uuid("Select a valid lead."),
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    awardingUniversityId: z
      .union([z.string().uuid("Select a valid awarding university."), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value === "" || value == null ? null : value)),
    mode: z.enum(["EXISTING", "NEW"]),
    applicantId: z.string().uuid("Select a valid applicant.").optional().nullable(),
    firstName: z.string().optional(),
    middleName: z.string().optional().nullable(),
    lastName: z.string().optional(),
    email: z.string().optional().nullable(),
    mobile: z.string().optional(),
    alternateMobile: z.string().optional().nullable(),
    dateOfBirth: z.string().optional().nullable(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode === "EXISTING" && !value.applicantId) {
      ctx.addIssue({
        code: "custom",
        path: ["applicantId"],
        message: "Select an existing applicant.",
      });
    }
    if (value.mode === "NEW") {
      const parsed = admissionApplicantInputSchema.safeParse({
        firstName: value.firstName,
        middleName: value.middleName,
        lastName: value.lastName,
        email: value.email,
        mobile: value.mobile,
        alternateMobile: value.alternateMobile,
        dateOfBirth: value.dateOfBirth,
      });
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          ctx.addIssue({
            code: "custom",
            path: issue.path,
            message: issue.message,
          });
        }
      }
    }
  });

export const admissionLeadDuplicateSearchSchema = z
  .object({
    email: z.unknown().optional(),
    mobile: z.unknown().optional(),
    search: z.unknown().optional(),
  })
  .transform((input) => {
    const rawEmail = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const email =
      rawEmail.length === 0
        ? null
        : z.string().email().safeParse(rawEmail).success
          ? rawEmail
          : null;
    const mobile = typeof input.mobile === "string" ? input.mobile.trim() : "";
    const search = typeof input.search === "string" ? input.search.trim().slice(0, MAX_SEARCH) : "";
    return { email, mobile, search };
  });

const DATE_PRESETS = [
  "ALL",
  "TODAY",
  "YESTERDAY",
  "LAST_7_DAYS",
  "LAST_30_DAYS",
  "THIS_MONTH",
  "LAST_MONTH",
  "CUSTOM",
] as const;

function parseDatePreset(value: unknown) {
  return typeof value === "string" && (DATE_PRESETS as readonly string[]).includes(value)
    ? (value as (typeof DATE_PRESETS)[number])
    : "ALL";
}

function parseIsoDateInput(value: unknown) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : "";
}

export const admissionsLeadsListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    sort: z.unknown().optional(),
    status: z.unknown().optional(),
    source: z.unknown().optional(),
    closingSource: z.unknown().optional(),
    assignedToUserId: z.unknown().optional(),
    programmeId: z.unknown().optional(),
    followUpDue: z.unknown().optional(),
    mine: z.unknown().optional(),
    queue: z.unknown().optional(),
    journey: z.unknown().optional(),
    campaign: z.unknown().optional(),
    createdPreset: z.unknown().optional(),
    createdFrom: z.unknown().optional(),
    createdTo: z.unknown().optional(),
    activityPreset: z.unknown().optional(),
    activityFrom: z.unknown().optional(),
    activityTo: z.unknown().optional(),
    followUpPreset: z.unknown().optional(),
    followUpFrom: z.unknown().optional(),
    followUpTo: z.unknown().optional(),
    createdByUserId: z.unknown().optional(),
    vendor: z.unknown().optional(),
    vendorSourceId: z.unknown().optional(),
    creationMethod: z.unknown().optional(),
    importPreset: z.unknown().optional(),
    importFrom: z.unknown().optional(),
    importTo: z.unknown().optional(),
    importBatchId: z.unknown().optional(),
    /** Keyset cursor (created_at ISO) for Next-page seeks — avoids deep OFFSET. */
    afterCreatedAt: z.unknown().optional(),
    /** Keyset cursor id — tie-breaker with afterCreatedAt. */
    afterId: z.unknown().optional(),
    /** Prefetch-only: skip MANUAL_IMPORT attribution round-trips. */
    skipAttribution: z.unknown().optional(),
    /** Page-size / Next flips: skip exact COUNT when client already has an authoritative total. */
    skipCount: z.unknown().optional(),
    /** Focus Lead Desk on these lead ids (import-summary Open, etc.). */
    ids: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    // Lead Desk DataTable: 10/20/50/100/200, default 50 (not the app-wide 25).
    const pageSizeRaw = toPositiveInt(input.pageSize, LEAD_DESK_DEFAULT_PAGE_SIZE);
    const pageSize = (LEAD_DESK_PAGE_SIZES as readonly number[]).includes(pageSizeRaw)
      ? pageSizeRaw
      : LEAD_DESK_DEFAULT_PAGE_SIZE;
    const sort = parseLeadDeskSortParam(input.sort);
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const statusFilter = parseLeadStatusFilter(input.status);
    const status =
      statusFilter.statusValues.length <= 1
        ? statusFilter.status
        : (encodeFilterCsv(statusFilter.statusValues) as AdmissionLeadStatus | "ALL");
    const normalizeSource = (value: unknown) => {
      const raw = typeof value === "string" ? value.trim() : "";
      if (!raw || raw === "ALL") return "ALL";
      return (
        raw
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "_")
          .replace(/^_|_$/g, "") || "ALL"
      );
    };
    const sourceFilter = parseLeadSourceFilter(input.source);
    const source =
      sourceFilter.sourceValues.length <= 1
        ? sourceFilter.source
        : encodeFilterCsv(sourceFilter.sourceValues);
    const closingSource = normalizeSource(input.closingSource);
    const assignedFilter = parseUuidFilterList(input.assignedToUserId);
    const assignedToUserId =
      assignedFilter.values.length <= 1
        ? assignedFilter.value
        : encodeFilterCsv(assignedFilter.values);
    const programmeFilter = parseUuidFilterList(input.programmeId);
    const programmeId =
      programmeFilter.values.length <= 1
        ? programmeFilter.value
        : encodeFilterCsv(programmeFilter.values);
    const followUpDue =
      typeof input.followUpDue === "string" &&
      (ADMISSION_LEAD_FOLLOWUP_DUE_FILTERS as readonly string[]).includes(input.followUpDue)
        ? (input.followUpDue as AdmissionLeadFollowupDueFilter)
        : "ALL";
    const mine =
      input.mine === true ||
      input.mine === "true" ||
      input.mine === "1" ||
      input.mine === "yes";
    const queueRaw = typeof input.queue === "string" ? input.queue : "ALL";
    const queue = (
      [
        "ALL",
        "MY",
        "NEEDS_FOLLOW_UP",
        "OVERDUE",
        "QUALIFIED",
        "CONVERTED",
        "UNASSIGNED",
        "ASSIGNED",
        "HISTORY",
      ] as const
    ).includes(queueRaw as "ALL")
      ? (queueRaw as
          | "ALL"
          | "MY"
          | "NEEDS_FOLLOW_UP"
          | "OVERDUE"
          | "QUALIFIED"
          | "CONVERTED"
          | "UNASSIGNED"
          | "ASSIGNED"
          | "HISTORY")
      : "ALL";
    const journeyRaw = typeof input.journey === "string" ? input.journey : "ALL";
    const journey = (["ALL", "NOT_APPLIED", "HAS_APPLICATION"] as const).includes(
      journeyRaw as "ALL",
    )
      ? (journeyRaw as "ALL" | "NOT_APPLIED" | "HAS_APPLICATION")
      : "ALL";
    const campaign =
      typeof input.campaign === "string" ? input.campaign.trim().slice(0, MAX_SEARCH) : "";
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      sort,
      status: status as AdmissionLeadStatus | "ALL" | string,
      statusValues: statusFilter.statusValues,
      source: source as AdmissionLeadSource | "ALL" | string,
      sourceValues: sourceFilter.sourceValues,
      closingSource,
      assignedToUserId,
      assignedToUserIds: assignedFilter.values,
      programmeId,
      programmeIds: programmeFilter.values,
      followUpDue,
      mine,
      queue,
      journey,
      campaign,
      createdPreset: parseDatePreset(input.createdPreset),
      createdFrom: parseIsoDateInput(input.createdFrom),
      createdTo: parseIsoDateInput(input.createdTo),
      activityPreset: parseDatePreset(input.activityPreset),
      activityFrom: parseIsoDateInput(input.activityFrom),
      activityTo: parseIsoDateInput(input.activityTo),
      followUpPreset: parseDatePreset(input.followUpPreset),
      followUpFrom: parseIsoDateInput(input.followUpFrom),
      followUpTo: parseIsoDateInput(input.followUpTo),
      createdByUserId: (() => {
        const createdByFilter = parseUuidFilterList(input.createdByUserId);
        return createdByFilter.values.length <= 1
          ? createdByFilter.value
          : encodeFilterCsv(createdByFilter.values);
      })(),
      createdByUserIds: parseUuidFilterList(input.createdByUserId).values,
      vendor: (() => {
        const vendorFilter = parseLeadSourceFilter(input.vendor);
        return vendorFilter.sourceValues.length <= 1
          ? vendorFilter.source
          : encodeFilterCsv(vendorFilter.sourceValues);
      })(),
      vendorValues: parseLeadSourceFilter(input.vendor).sourceValues,
      vendorSourceIds: parseUuidFilterList(input.vendorSourceId).values,
      creationMethod: (() => {
        const raw = typeof input.creationMethod === "string" ? input.creationMethod.trim() : "";
        if (!raw || raw === "ALL") return "ALL";
        const values = raw
          .split(",")
          .map((value) => value.trim().toUpperCase())
          .filter(Boolean);
        return values.length <= 1 ? (values[0] ?? "ALL") : encodeFilterCsv(values);
      })(),
      creationMethodValues: (() => {
        const raw = typeof input.creationMethod === "string" ? input.creationMethod.trim() : "";
        if (!raw || raw === "ALL") return [] as string[];
        return raw
          .split(",")
          .map((value) => value.trim().toUpperCase())
          .filter(Boolean);
      })(),
      importPreset: parseDatePreset(input.importPreset),
      importFrom: parseIsoDateInput(input.importFrom),
      importTo: parseIsoDateInput(input.importTo),
      importBatchId: (() => {
        const raw =
          typeof input.importBatchId === "string" ? input.importBatchId.trim() : "";
        if (!raw || raw.toUpperCase() === "ALL") return "";
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          raw,
        )
          ? raw
          : "";
      })(),
      afterCreatedAt: (() => {
        const raw =
          typeof input.afterCreatedAt === "string" ? input.afterCreatedAt.trim() : "";
        if (!raw) return null;
        const ms = Date.parse(raw);
        return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
      })(),
      afterId: (() => {
        const raw = typeof input.afterId === "string" ? input.afterId.trim() : "";
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          raw,
        )
          ? raw
          : null;
      })(),
      skipAttribution:
        input.skipAttribution === true ||
        input.skipAttribution === "true" ||
        input.skipAttribution === "1",
      skipCount:
        input.skipCount === true ||
        input.skipCount === "true" ||
        input.skipCount === "1",
      focusLeadIds: parseUuidFilterList(input.ids).values.slice(0, 100),
    };
  });

export const admissionsAssignmentHistoryQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    reassignmentStatus: z.unknown().optional(),
    previousAssigneeId: z.unknown().optional(),
    newAssigneeId: z.unknown().optional(),
    reassignedById: z.unknown().optional(),
    historyDateFrom: z.unknown().optional(),
    historyDateTo: z.unknown().optional(),
    historySource: z.unknown().optional(),
    historyProgrammeId: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const search =
      typeof input.search === "string" ? input.search.trim().slice(0, MAX_SEARCH) : "";
    const statusRaw =
      typeof input.reassignmentStatus === "string"
        ? input.reassignmentStatus.trim().toUpperCase()
        : "ALL";
    const reassignmentStatus = (
      ["ALL", "REASSIGNED", "INITIAL_ASSIGNED", "UNASSIGNED"] as const
    ).includes(statusRaw as "ALL")
      ? (statusRaw as "ALL" | "REASSIGNED" | "INITIAL_ASSIGNED" | "UNASSIGNED")
      : "ALL";
    const parseUuidOrEmpty = (value: unknown) =>
      typeof value === "string" && z.string().uuid().safeParse(value.trim()).success
        ? value.trim()
        : "";
    const rawSource =
      typeof input.historySource === "string" ? input.historySource.trim() : "";
    const historySource =
      !rawSource || rawSource.toUpperCase() === "ALL"
        ? "ALL"
        : rawSource
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "_")
            .replace(/^_|_$/g, "") || "ALL";
    const parseDate = (value: unknown) =>
      typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : "";

    return {
      page,
      pageSize,
      search,
      reassignmentStatus,
      previousAssigneeId: parseUuidOrEmpty(input.previousAssigneeId),
      newAssigneeId: parseUuidOrEmpty(input.newAssigneeId),
      reassignedById: parseUuidOrEmpty(input.reassignedById),
      historyDateFrom: parseDate(input.historyDateFrom),
      historyDateTo: parseDate(input.historyDateTo),
      historySource,
      historyProgrammeId: parseUuidOrEmpty(input.historyProgrammeId),
    };
  });

export const admissionsLeadAssignmentSettingsUpdateSchema = z
  .object({
    mode: z.enum(ADMISSION_LEAD_ASSIGNMENT_MODES),
    fallbackMode: z.enum(ADMISSION_LEAD_ASSIGNMENT_FALLBACK_MODES),
    firstContactSlaMinutes: z
      .union([z.coerce.number().int().min(1).max(10080), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value === "" || value == null ? null : value)),
  })
  .strict();

export const admissionsLeadAssignmentProgrammeRuleInputSchema = z
  .object({
    id: z.string().uuid("Select a valid rule.").optional(),
    programmeId: optionalUuid,
    admissionProgramOfferingId: optionalUuid,
    assigneeUserId: z.string().uuid("Select a valid assignee."),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.programmeId && !value.admissionProgramOfferingId) {
      ctx.addIssue({
        code: "custom",
        path: ["programmeId"],
        message: "Select a programme or a programme offering.",
      });
    }
    if (value.programmeId && value.admissionProgramOfferingId) {
      ctx.addIssue({
        code: "custom",
        path: ["admissionProgramOfferingId"],
        message: "Choose either a programme or a specific offering, not both.",
      });
    }
  });

export const admissionsLeadAssignmentProgrammeRuleStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid rule."),
    status: z.enum(ADMISSION_LEAD_ASSIGNMENT_PROGRAMME_RULE_STATUSES),
  })
  .strict();

export const admissionLeadReassignSchema = z
  .object({
    leadId: z.string().uuid("Select a valid lead."),
    newAssigneeUserId: z.string().uuid("Select a valid assignee."),
    reason: requiredTrimmed(1000, "Reason"),
    adminRemarks: z
      .union([z.string().trim().max(2000), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value ? value : null)),
    expectedPreviousOwnerUserId: optionalUuid,
    expectedActorUserId: optionalUuid,
  })
  .strict();

const admissionLeadIdListSchema = z
  .union([z.array(z.string().uuid()), z.string()])
  .transform((value) => {
    const list = Array.isArray(value)
      ? value
      : String(value)
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean);
    return list.filter((id) => z.string().uuid().safeParse(id).success);
  })
  .refine((value) => value.length > 0, "Select at least one lead.")
  .refine((value) => value.length <= 500, "You can select at most 500 leads at a time.");

export const ADMISSION_LEAD_ARCHIVE_REASONS = [
  "DUPLICATE",
  "CREATED_BY_MISTAKE",
  "INVALID_RECORD",
  "NO_LONGER_REQUIRED",
  "TEST_DATA",
  "OTHER",
] as const;

export type AdmissionLeadArchiveReason = (typeof ADMISSION_LEAD_ARCHIVE_REASONS)[number];

export const ADMISSION_LEAD_ARCHIVE_REASON_LABELS: Record<AdmissionLeadArchiveReason, string> = {
  DUPLICATE: "Duplicate lead",
  CREATED_BY_MISTAKE: "Incorrect entry",
  INVALID_RECORD: "Invalid contact details",
  NO_LONGER_REQUIRED: "No longer required",
  TEST_DATA: "Test entry",
  OTHER: "Other",
};

const admissionLeadBulkDeleteIdListSchema = z
  .union([z.array(z.string().uuid()), z.string()])
  .transform((value) => {
    const list = Array.isArray(value)
      ? value
      : String(value)
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean);
    // Deduplicate while preserving first-seen order.
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const id of list) {
      if (!z.string().uuid().safeParse(id).success) continue;
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(id);
    }
    return unique;
  })
  .refine((value) => value.length > 0, "Select at least one lead.")
  .refine(
    (value) => value.length <= ADMISSION_LEAD_DELETE_MAX_SELECTION,
    admissionLeadDeleteSelectionLimitMessage(),
  );

export const admissionLeadBulkDeleteSchema = z
  .object({
    leadIds: admissionLeadBulkDeleteIdListSchema,
    reason: z.enum(ADMISSION_LEAD_ARCHIVE_REASONS),
    reasonNotes: z
      .string()
      .trim()
      .max(500, "Keep the archive note under 500 characters.")
      .optional()
      .or(z.literal("")),
    /** Stable id across client-side chunked bulk deletes. */
    bulkOperationId: z.string().uuid().optional(),
    /** When false, skip notify fan-out (intermediate chunks). Default true. */
    finalizeNotify: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.reason === "OTHER" && !value.reasonNotes?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["reasonNotes"],
        message: "Add a short note when choosing Other.",
      });
    }
  });

export const admissionLeadBulkAssignSchema = z
  .object({
    leadIds: admissionLeadIdListSchema,
    assigneeUserId: optionalUuid,
    fromCounsellorUserId: optionalUuid,
    expectedActorUserId: optionalUuid,
    /**
     * Optional for bulk first-assignment-only batches.
     * Server rejects empty reason when any selected lead already has an owner
     * that would be reassigned.
     */
    reason: optionalTrimmed(1000),
    adminRemarks: optionalTrimmed(2000),
    useEngine: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("on"), z.literal("")])
      .optional()
      .transform((value) => value === true || value === "true" || value === "on"),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.assigneeUserId && !value.useEngine) {
      ctx.addIssue({
        code: "custom",
        path: ["assigneeUserId"],
        message: "Select an assignee or use the assignment engine.",
      });
    }
  });

export const admissionLeadImportPreviewMetaSchema = z
  .object({
    fixedSource: z
      .union([z.enum(ADMISSION_LEAD_SOURCES), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value ? value : null)),
    assignmentStrategy: z
      .enum(["UNASSIGNED", "FIXED_STAFF", "COUNSELLOR_COLUMN"])
      .optional()
      .default("UNASSIGNED"),
    fixedAssigneeUserId: optionalUuid,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.assignmentStrategy === "FIXED_STAFF" && !value.fixedAssigneeUserId) {
      ctx.addIssue({
        code: "custom",
        path: ["fixedAssigneeUserId"],
        message: "Select a team member to assign imported leads to.",
      });
    }
    if (value.assignmentStrategy !== "FIXED_STAFF" && value.fixedAssigneeUserId) {
      ctx.addIssue({
        code: "custom",
        path: ["fixedAssigneeUserId"],
        message: "Fixed assignee is only valid for Assign all to one team member.",
      });
    }
  });

export const admissionLeadImportDeleteSchema = z.object({
  batchIds: z.array(z.string().uuid()).min(1).max(50),
  reason: z.string().trim().min(1, "Enter a deletion reason.").max(500),
  confirmed: z.literal(true),
}).strict();

export const admissionLeadImportConfirmSchema = z
  .object({
    batchId: z.string().uuid("Select a valid import batch."),
  })
  .strict();

export const admissionLeadImportBatchIdSchema = z
  .object({
    id: z.string().uuid("Select a valid import batch."),
  })
  .strict();

export const admissionDocumentTypeInputSchema = z
  .object({
    code: requiredTrimmed(MAX_CODE, "Code").transform(normalizeAdmissionsCode),
    name: requiredTrimmed(MAX_NAME, "Name"),
    description: optionalTrimmed(500),
    category: z.enum(ADMISSION_DOCUMENT_CATEGORIES),
    allowedMimeTypes: z
      .union([z.array(z.string()), z.string()])
      .transform((value) => {
        const list = Array.isArray(value)
          ? value
          : String(value)
              .split(",")
              .map((part) => part.trim())
              .filter(Boolean);
        return list.length > 0 ? list : [...ADMISSION_DEFAULT_ALLOWED_MIME_TYPES];
      })
      .refine(
        (value) =>
          value.every((mime) =>
            (ADMISSION_DEFAULT_ALLOWED_MIME_TYPES as readonly string[]).includes(mime),
          ),
        "Only PDF, JPEG, and PNG are allowed.",
      ),
    maxFileSizeMb: z.coerce.number().int().min(1).max(25),
  })
  .strict();

export const admissionDocumentTypeUpdateSchema = admissionDocumentTypeInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid document type.") }).strict(),
);

export const admissionDocumentTypeStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid document type."),
    status: z.enum(ADMISSION_DOCUMENT_TYPE_STATUSES),
  })
  .strict();

export const admissionDocumentRequirementInputSchema = z
  .object({
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    documentTypeId: z.string().uuid("Select a valid document type."),
    requirementLevel: z.enum(ADMISSION_DOCUMENT_REQUIREMENT_LEVELS),
    displayOrder: z.coerce.number().int().min(0).max(9999).default(100),
    instructions: optionalTrimmed(1000),
  })
  .strict();

export const admissionDocumentRequirementUpdateSchema = admissionDocumentRequirementInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid requirement.") }).strict(),
);

export const admissionDocumentRequirementStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid requirement."),
    status: z.enum(ADMISSION_DOCUMENT_REQUIREMENT_STATUSES),
  })
  .strict();

export const admissionDocumentVerifySchema = z
  .object({
    id: z.string().uuid("Select a valid document."),
    toStatus: z.enum(ADMISSION_APPLICATION_DOCUMENT_STATUSES),
    reason: optionalTrimmed(1000),
    remarks: optionalTrimmed(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.toStatus === "REJECTED" && !value.reason) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "Rejection reason is required.",
      });
    }
    if (!["UNDER_REVIEW", "VERIFIED", "REJECTED"].includes(value.toStatus)) {
      ctx.addIssue({
        code: "custom",
        path: ["toStatus"],
        message: "Invalid verification transition.",
      });
    }
  });

export const admissionDocumentUploadMetaSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    documentTypeId: z.string().uuid("Select a valid document type."),
    documentRequirementId: optionalUuid,
  })
  .strict();

const eligibilityCriteriaSchema = z
  .object({
    minimum_percentage: z.coerce.number().min(0).max(100).nullable().optional(),
    required_qualification: optionalTrimmed(200),
    minimum_age: z.coerce.number().int().min(0).max(120).nullable().optional(),
    maximum_age: z.coerce.number().int().min(0).max(120).nullable().optional(),
    minimum_work_experience_years: z.coerce.number().min(0).max(60).nullable().optional(),
    requires_verified_documents: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("")])
      .optional()
      .transform((value) => {
        if (value === true || value === "true") return true;
        if (value === false || value === "false") return false;
        return null;
      }),
    manual_review_required: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("")])
      .optional()
      .transform((value) => {
        if (value === true || value === "true") return true;
        if (value === false || value === "false") return false;
        return null;
      }),
    notes: optionalTrimmed(500),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.minimum_age != null &&
      value.maximum_age != null &&
      value.minimum_age > value.maximum_age
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["maximum_age"],
        message: "Maximum age must be on or after minimum age.",
      });
    }
  });

export const admissionEligibilityRuleInputSchema = z
  .object({
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    code: requiredTrimmed(MAX_CODE, "Code").transform(normalizeAdmissionsCode),
    name: requiredTrimmed(MAX_NAME, "Name"),
    description: optionalTrimmed(1000),
    category: z.enum(ADMISSION_ELIGIBILITY_RULE_CATEGORIES),
    isMandatory: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("on"), z.literal("")])
      .optional()
      .transform((value) => {
        if (value === false || value === "false" || value === "") return false;
        if (value === true || value === "true" || value === "on") return true;
        return true;
      }),
    displayOrder: z.coerce.number().int().min(0).max(9999).default(100),
    criteria: z
      .union([eligibilityCriteriaSchema, z.string(), z.record(z.string(), z.unknown())])
      .optional()
      .transform((value) => {
        if (!value) return {};
        if (typeof value === "string") {
          try {
            const parsed = JSON.parse(value) as unknown;
            const result = eligibilityCriteriaSchema.safeParse(parsed);
            return result.success ? result.data : {};
          } catch {
            return {};
          }
        }
        const result = eligibilityCriteriaSchema.safeParse(value);
        return result.success ? result.data : {};
      }),
  })
  .strict();

export const admissionEligibilityRuleUpdateSchema = admissionEligibilityRuleInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid eligibility rule.") }).strict(),
);

export const admissionEligibilityRuleStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid eligibility rule."),
    status: z.enum(ADMISSION_ELIGIBILITY_RULE_STATUSES),
  })
  .strict();

export const admissionEligibilityRuleResultUpdateSchema = z
  .object({
    id: z.string().uuid("Select a valid rule result."),
    resultStatus: z.enum(ADMISSION_ELIGIBILITY_RULE_RESULT_STATUSES),
    remarks: optionalTrimmed(1000),
  })
  .strict();

export const admissionEligibilityFinalizeSchema = z
  .object({
    id: z.string().uuid("Select a valid eligibility review."),
    toStatus: z.enum(ADMISSION_ELIGIBILITY_REVIEW_STATUSES),
    decisionReason: optionalTrimmed(1000),
    conditions: optionalTrimmed(1000),
    remarks: optionalTrimmed(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.toStatus === "CONDITIONALLY_ELIGIBLE" && !value.conditions) {
      ctx.addIssue({
        code: "custom",
        path: ["conditions"],
        message: "Conditions are required for conditional eligibility.",
      });
    }
    if (value.toStatus === "NOT_ELIGIBLE" && !value.decisionReason) {
      ctx.addIssue({
        code: "custom",
        path: ["decisionReason"],
        message: "Decision reason is required when not eligible.",
      });
    }
    if (
      ![
        "IN_REVIEW",
        "ELIGIBLE",
        "CONDITIONALLY_ELIGIBLE",
        "NOT_ELIGIBLE",
        "PENDING_INFORMATION",
      ].includes(value.toStatus)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["toStatus"],
        message: "Invalid eligibility transition.",
      });
    }
  });

export const admissionAssessmentDefinitionInputSchema = z
  .object({
    code: requiredTrimmed(MAX_CODE, "Code").transform(normalizeAdmissionsCode),
    name: requiredTrimmed(MAX_NAME, "Name"),
    description: optionalTrimmed(1000),
    assessmentType: z.enum(ADMISSION_ASSESSMENT_TYPES),
    maximumMarks: z.coerce.number().positive().max(10000),
    passMarks: z.coerce.number().min(0).max(10000),
    durationMinutes: z
      .union([z.coerce.number().int().positive().max(1440), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value === "" || value == null ? null : value)),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.passMarks > value.maximumMarks) {
      ctx.addIssue({
        code: "custom",
        path: ["passMarks"],
        message: "Pass marks cannot exceed maximum marks.",
      });
    }
  });

export const admissionAssessmentDefinitionUpdateSchema =
  admissionAssessmentDefinitionInputSchema.and(
    z.object({ id: z.string().uuid("Select a valid assessment.") }).strict(),
  );

export const admissionAssessmentDefinitionStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid assessment."),
    status: z.enum(ADMISSION_ASSESSMENT_DEFINITION_STATUSES),
  })
  .strict();

export const admissionProgramAssessmentInputSchema = z
  .object({
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    assessmentDefinitionId: z.string().uuid("Select a valid assessment."),
    requirementLevel: z.enum(ADMISSION_PROGRAM_ASSESSMENT_LEVELS),
    maximumAttempts: z.coerce.number().int().min(1).max(10).default(1),
    passMarksOverride: z
      .union([z.coerce.number().min(0).max(10000), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value === "" || value == null ? null : value)),
    instructions: optionalTrimmed(1000),
  })
  .strict();

export const admissionProgramAssessmentUpdateSchema = admissionProgramAssessmentInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid programme assessment.") }).strict(),
);

export const admissionProgramAssessmentStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid programme assessment."),
    status: z.enum(ADMISSION_PROGRAM_ASSESSMENT_STATUSES),
  })
  .strict();

export const admissionAssessmentScheduleSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    programAssessmentId: z.string().uuid("Select a valid programme assessment."),
    scheduledAt: z.string().min(1, "Schedule date/time is required."),
    mode: z.enum(ADMISSION_ASSESSMENT_MODES),
    venueOrLink: optionalTrimmed(500),
  })
  .strict();

export const admissionAssessmentRescheduleSchema = z
  .object({
    id: z.string().uuid("Select a valid attempt."),
    scheduledAt: z.string().min(1, "Schedule date/time is required."),
    mode: z.enum(ADMISSION_ASSESSMENT_MODES),
    venueOrLink: optionalTrimmed(500),
  })
  .strict();

export const admissionAssessmentAttemptIdSchema = z
  .object({
    id: z.string().uuid("Select a valid attempt."),
  })
  .strict();

export const admissionAssessmentResultSchema = z
  .object({
    id: z.string().uuid("Select a valid attempt."),
    score: z.coerce.number().min(0).max(10000),
    remarks: optionalTrimmed(1000),
  })
  .strict();

export const admissionInterviewRoundInputSchema = z
  .object({
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    code: requiredTrimmed(MAX_CODE, "Code").transform(normalizeAdmissionsCode),
    name: requiredTrimmed(MAX_NAME, "Name"),
    description: optionalTrimmed(1000),
    roundOrder: z.coerce.number().int().min(1).max(20),
    interviewType: z.enum(ADMISSION_INTERVIEW_TYPES),
    isRequired: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("on"), z.literal("")])
      .optional()
      .transform((value) => {
        if (value === false || value === "false" || value === "") return false;
        return true;
      }),
    durationMinutes: z.coerce.number().int().min(5).max(480).default(30),
    minimumPanelSize: z.coerce.number().int().min(1).max(10).default(1),
    maximumAttempts: z.coerce.number().int().min(1).max(10).default(2),
    minimumRecommendedScore: z
      .union([z.coerce.number().min(0).max(10000), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value === "" || value == null ? null : value)),
    instructions: optionalTrimmed(1000),
  })
  .strict();

export const admissionInterviewRoundUpdateSchema = admissionInterviewRoundInputSchema.and(
  z.object({ id: z.string().uuid("Select a valid interview round.") }).strict(),
);

export const admissionInterviewRoundStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid interview round."),
    status: z.enum(["ACTIVE", "INACTIVE"]),
  })
  .strict();

export const admissionInterviewCriterionInputSchema = z
  .object({
    interviewRoundId: z.string().uuid("Select a valid interview round."),
    code: requiredTrimmed(MAX_CODE, "Code").transform(normalizeAdmissionsCode),
    name: requiredTrimmed(MAX_NAME, "Name"),
    description: optionalTrimmed(500),
    maximumScore: z.coerce.number().positive().max(1000),
    displayOrder: z.coerce.number().int().min(0).max(9999).default(100),
    isRequired: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("on"), z.literal("")])
      .optional()
      .transform((value) => {
        if (value === false || value === "false" || value === "") return false;
        return true;
      }),
  })
  .strict();

export const admissionInterviewCriterionStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid criterion."),
    status: z.enum(["ACTIVE", "INACTIVE"]),
  })
  .strict();

export const admissionInterviewScheduleSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    interviewRoundId: z.string().uuid("Select a valid interview round."),
    scheduledAt: z.string().min(1, "Schedule date/time is required."),
    mode: z.enum(ADMISSION_INTERVIEW_MODES),
    venue: optionalTrimmed(500),
    meetingLink: optionalTrimmed(1000),
    durationMinutes: z.coerce.number().int().min(5).max(480).optional(),
    panelUserIds: z
      .union([z.array(z.string().uuid()), z.string()])
      .transform((value) => {
        if (Array.isArray(value)) return value;
        return String(value)
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean);
      })
      .refine((value) => value.length > 0, "Select at least one panel member."),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode === "OFFLINE" && !value.venue) {
      ctx.addIssue({ code: "custom", path: ["venue"], message: "Venue is required for offline interviews." });
    }
    if (value.mode === "ONLINE" && !value.meetingLink) {
      ctx.addIssue({
        code: "custom",
        path: ["meetingLink"],
        message: "Meeting link is required for online interviews.",
      });
    }
    if (value.meetingLink && !isSafeHttpsMeetingUrl(value.meetingLink)) {
      ctx.addIssue({
        code: "custom",
        path: ["meetingLink"],
        message: "Enter a safe https meeting link.",
      });
    }
  });

export const admissionInterviewIdSchema = z
  .object({ id: z.string().uuid("Select a valid interview.") })
  .strict();

export const admissionInterviewRescheduleSchema = z
  .object({
    id: z.string().uuid("Select a valid interview."),
    scheduledAt: z.string().min(1, "Schedule date/time is required."),
    mode: z.enum(ADMISSION_INTERVIEW_MODES),
    venue: optionalTrimmed(500),
    meetingLink: optionalTrimmed(1000),
    reason: requiredTrimmed(1000, "Reason"),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.meetingLink && !isSafeHttpsMeetingUrl(value.meetingLink)) {
      ctx.addIssue({
        code: "custom",
        path: ["meetingLink"],
        message: "Enter a safe https meeting link.",
      });
    }
  });

export const admissionInterviewCancelSchema = z
  .object({
    id: z.string().uuid("Select a valid interview."),
    reason: requiredTrimmed(1000, "Reason"),
  })
  .strict();

export const admissionInterviewEvaluationSaveSchema = z
  .object({
    interviewId: z.string().uuid("Select a valid interview."),
    recommendation: z.enum(ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS).optional(),
    remarks: optionalTrimmed(2000),
    scoresJson: z.string().min(2, "Scores are required."),
  })
  .strict();

export const admissionInterviewEvaluationSubmitSchema = z
  .object({
    evaluationId: z.string().uuid("Select a valid evaluation."),
    recommendation: z.enum(ADMISSION_INTERVIEW_PANEL_RECOMMENDATIONS),
    remarks: optionalTrimmed(2000),
  })
  .strict();

export const admissionInterviewFinalizeSchema = z
  .object({
    id: z.string().uuid("Select a valid interview."),
    recommendation: z.enum(ADMISSION_INTERVIEW_FINAL_RECOMMENDATIONS),
    remarks: optionalTrimmed(2000),
  })
  .strict();

export const admissionSelectionDecisionSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    decision: z.enum(
      ADMISSION_SELECTION_DECISIONS.filter((d) => d !== "PENDING") as [
        "SELECTED",
        "WAITLISTED",
        "REJECTED",
        "HOLD",
      ],
    ),
    decisionReason: optionalTrimmed(1000),
    remarks: optionalTrimmed(2000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.decision === "REJECTED" || value.decision === "HOLD") &&
      !value.decisionReason
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["decisionReason"],
        message: "Reason is required for this decision.",
      });
    }
  });

export const admissionOfferCreateSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    validUntil: z.string().min(1, "Validity date/time is required."),
    conditionsText: optionalTrimmed(4000),
    instructionsText: optionalTrimmed(4000),
  })
  .strict();

export const admissionOfferIdSchema = z
  .object({ id: z.string().uuid("Select a valid offer.") })
  .strict();

export const admissionOfferUpdateDraftSchema = z
  .object({
    id: z.string().uuid("Select a valid offer."),
    validUntil: z.string().min(1, "Validity date/time is required."),
    conditionsText: optionalTrimmed(4000),
    instructionsText: optionalTrimmed(4000),
  })
  .strict();

export const admissionOfferReasonSchema = z
  .object({
    id: z.string().uuid("Select a valid offer."),
    reason: requiredTrimmed(1000, "Reason"),
  })
  .strict();

export const admissionOfferAcceptSchema = z
  .object({
    id: z.string().uuid("Select a valid offer."),
    remarks: optionalTrimmed(1000),
  })
  .strict();

export const admissionOfferReissueSchema = z
  .object({
    id: z.string().uuid("Select a valid offer."),
    validUntil: z.string().min(1, "Validity date/time is required."),
    conditionsText: optionalTrimmed(4000),
    instructionsText: optionalTrimmed(4000),
    reason: requiredTrimmed(1000, "Reason"),
  })
  .strict();

const offerListUniversitySchema = z.preprocess((value) => {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (raw === "NONE") return "NONE";
  return z.string().uuid().safeParse(raw).success ? raw : "";
}, z.union([z.literal(""), z.literal("NONE"), z.string().uuid()]));

export const admissionOfferListFilterSchema = z
  .object({
    status: z.enum(ADMISSION_OFFER_STATUSES).optional(),
    search: optionalTrimmed(200),
    expiringSoon: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("on"), z.literal("")])
      .optional()
      .transform((value) => value === true || value === "true" || value === "on"),
    awardingUniversityId: offerListUniversitySchema,
  })
  .strict();

export const admissionConfirmSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    remarks: optionalTrimmed(2000),
  })
  .strict();

export const admissionConfirmationCancelSchema = z
  .object({
    id: z.string().uuid("Select a valid confirmation."),
    reason: requiredTrimmed(1000, "Reason"),
    acknowledgeAcademicImpact: z
      .union([z.boolean(), z.literal("true"), z.literal("on"), z.literal("1")])
      .optional()
      .transform((value) => value === true || value === "true" || value === "on" || value === "1"),
    academicImpact: z
      .enum(["CLOSE_ACTIVE_ENROLMENT", "NONE"])
      .optional()
      .nullable(),
  })
  .strict();

export const admissionConfirmationIdSchema = z
  .object({ id: z.string().uuid("Select a valid confirmation.") })
  .strict();

const confirmationListStatusSchema = z.preprocess((value) => {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  return raw === "CONFIRMED" || raw === "CANCELLED" || raw === "READY" ? raw : undefined;
}, z.enum(["CONFIRMED", "CANCELLED", "READY"]).optional());

const confirmationListHandoverSchema = z.preprocess((value) => {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  return raw === "PENDING" ||
    raw === "COMPLETED" ||
    raw === "FAILED" ||
    raw === "NEEDS_REVIEW" ||
    raw === "NEEDS_RETRY" ||
    raw === "NONE"
    ? raw
    : undefined;
}, z.enum(["PENDING", "COMPLETED", "FAILED", "NEEDS_REVIEW", "NEEDS_RETRY", "NONE"]).optional());

const confirmationListSearchSchema = z.preprocess((value) => {
  const raw = typeof value === "string" ? value.trim() : "";
  return raw ? raw.slice(0, 200) : undefined;
}, z.string().max(200).optional());

const confirmationListUniversitySchema = z.preprocess((value) => {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (raw === "NONE") return "NONE";
  return z.string().uuid().safeParse(raw).success ? raw : "";
}, z.union([z.literal(""), z.literal("NONE"), z.string().uuid()]));

export const admissionConfirmationListFilterSchema = z
  .object({
    status: confirmationListStatusSchema,
    handoverStatus: confirmationListHandoverSchema,
    search: confirmationListSearchSchema,
    awardingUniversityId: confirmationListUniversitySchema,
    confirmedFrom: z.string().optional(),
    confirmedTo: z.string().optional(),
  })
  .strict();

export const admissionOfferingAcademicMappingSchema = z
  .object({
    admissionProgramOfferingId: z.string().uuid("Select a valid programme offering."),
    awardingUniversityId: z.string().uuid("Select a valid awarding university."),
    programmeId: z.string().uuid("Select a valid programme."),
    batchId: z.string().uuid("Select a valid batch."),
    semesterId: z.string().uuid("Select a valid semester."),
    sectionId: z.string().uuid("Select a valid section."),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional().default("ACTIVE"),
  })
  .strict();

export const handoverConfirmSchema = z
  .object({
    confirmationId: z.string().uuid("Select a valid confirmation."),
  })
  .strict();

export const admissionStudentHandoverIdSchema = z
  .object({ id: z.string().uuid("Select a valid handover.") })
  .strict();

const discussionMeetingModeSchema = z.enum(["ONLINE", "IN_PERSON", "PHONE"]).nullable().optional();

export const admissionCounsellorDiscussionListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    status: z.unknown().optional(),
    awardingUniversityId: z.unknown().optional(),
    programmeId: z.unknown().optional(),
    counsellorId: z.unknown().optional(),
    intakeId: z.unknown().optional(),
    scheduledFrom: z.unknown().optional(),
    scheduledTo: z.unknown().optional(),
    completedFrom: z.unknown().optional(),
    completedTo: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const statusRaw =
      typeof input.status === "string" ? input.status.trim().toUpperCase() : "AWAITING";
    const status =
      statusRaw === "SCHEDULED" ||
      statusRaw === "COMPLETED" ||
      statusRaw === "CANCELLED" ||
      statusRaw === "AWAITING"
        ? statusRaw
        : "AWAITING";
    const awardingRaw =
      typeof input.awardingUniversityId === "string" ? input.awardingUniversityId.trim() : "";
    const awardingUniversityId =
      awardingRaw === "NONE"
        ? "NONE"
        : z.string().uuid().safeParse(awardingRaw).success
          ? awardingRaw
          : "";
    const programmeId =
      typeof input.programmeId === "string" && z.string().uuid().safeParse(input.programmeId).success
        ? input.programmeId
        : "";
    const counsellorId =
      typeof input.counsellorId === "string" &&
      z.string().uuid().safeParse(input.counsellorId).success
        ? input.counsellorId
        : "";
    const intakeId =
      typeof input.intakeId === "string" && z.string().uuid().safeParse(input.intakeId).success
        ? input.intakeId
        : "";
    const asDate = (value: unknown) => {
      if (typeof value !== "string") return "";
      const trimmed = value.trim();
      if (!trimmed) return "";
      return Number.isFinite(Date.parse(trimmed)) ? trimmed : "";
    };
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      status: status as "AWAITING" | "SCHEDULED" | "COMPLETED" | "CANCELLED",
      awardingUniversityId,
      programmeId,
      counsellorId,
      intakeId,
      scheduledFrom: asDate(input.scheduledFrom),
      scheduledTo: asDate(input.scheduledTo),
      completedFrom: asDate(input.completedFrom),
      completedTo: asDate(input.completedTo),
    };
  });

export const admissionFeeDiscussionListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    status: z.unknown().optional(),
    awardingUniversityId: z.unknown().optional(),
    programmeId: z.unknown().optional(),
    counsellorId: z.unknown().optional(),
    intakeId: z.unknown().optional(),
    scheduledFrom: z.unknown().optional(),
    scheduledTo: z.unknown().optional(),
    completedFrom: z.unknown().optional(),
    completedTo: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const statusRaw =
      typeof input.status === "string" ? input.status.trim().toUpperCase() : "AWAITING";
    const status =
      statusRaw === "SCHEDULED" ||
      statusRaw === "COMPLETED" ||
      statusRaw === "CANCELLED" ||
      statusRaw === "AWAITING"
        ? statusRaw
        : "AWAITING";
    const awardingRaw =
      typeof input.awardingUniversityId === "string" ? input.awardingUniversityId.trim() : "";
    const awardingUniversityId =
      awardingRaw === "NONE"
        ? "NONE"
        : z.string().uuid().safeParse(awardingRaw).success
          ? awardingRaw
          : "";
    const programmeId =
      typeof input.programmeId === "string" && z.string().uuid().safeParse(input.programmeId).success
        ? input.programmeId
        : "";
    const counsellorId =
      typeof input.counsellorId === "string" &&
      z.string().uuid().safeParse(input.counsellorId).success
        ? input.counsellorId
        : "";
    const intakeId =
      typeof input.intakeId === "string" && z.string().uuid().safeParse(input.intakeId).success
        ? input.intakeId
        : "";
    const asDate = (value: unknown) => {
      if (typeof value !== "string") return "";
      const trimmed = value.trim();
      if (!trimmed) return "";
      return Number.isFinite(Date.parse(trimmed)) ? trimmed : "";
    };
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      status: status as "AWAITING" | "SCHEDULED" | "COMPLETED" | "CANCELLED",
      awardingUniversityId,
      programmeId,
      counsellorId,
      intakeId,
      scheduledFrom: asDate(input.scheduledFrom),
      scheduledTo: asDate(input.scheduledTo),
      completedFrom: asDate(input.completedFrom),
      completedTo: asDate(input.completedTo),
    };
  });

export const admissionSelectedStudentsListQuerySchema = z
  .object({
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
    search: z.unknown().optional(),
    scope: z.unknown().optional(),
    offerBucket: z.unknown().optional(),
    awardingUniversityId: z.unknown().optional(),
    programmeId: z.unknown().optional(),
    counsellorId: z.unknown().optional(),
    intakeId: z.unknown().optional(),
    selectedFrom: z.unknown().optional(),
    selectedTo: z.unknown().optional(),
  })
  .transform((input) => {
    const page = toPositiveInt(input.page, DEFAULT_PAGE);
    const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
    const rawSearch = typeof input.search === "string" ? input.search.trim() : "";
    const scopeRaw =
      typeof input.scope === "string" ? input.scope.trim().toUpperCase() : "ACTIVE";
    const scope = scopeRaw === "HISTORY" ? "HISTORY" : "ACTIVE";
    const offerRaw =
      typeof input.offerBucket === "string" ? input.offerBucket.trim().toUpperCase() : "";
    const offerBucket =
      offerRaw === "AWAITING_OFFER" ||
      offerRaw === "OFFER_OPEN" ||
      offerRaw === "OFFER_ACCEPTED"
        ? offerRaw
        : "";
    const awardingRaw =
      typeof input.awardingUniversityId === "string" ? input.awardingUniversityId.trim() : "";
    const awardingUniversityId =
      awardingRaw === "NONE"
        ? "NONE"
        : z.string().uuid().safeParse(awardingRaw).success
          ? awardingRaw
          : "";
    const programmeId =
      typeof input.programmeId === "string" && z.string().uuid().safeParse(input.programmeId).success
        ? input.programmeId
        : "";
    const counsellorId =
      typeof input.counsellorId === "string" &&
      z.string().uuid().safeParse(input.counsellorId).success
        ? input.counsellorId
        : "";
    const intakeId =
      typeof input.intakeId === "string" && z.string().uuid().safeParse(input.intakeId).success
        ? input.intakeId
        : "";
    const asDate = (value: unknown) => {
      if (typeof value !== "string") return "";
      const trimmed = value.trim();
      if (!trimmed) return "";
      return Number.isFinite(Date.parse(trimmed)) ? trimmed : "";
    };
    return {
      page,
      pageSize,
      search: rawSearch.slice(0, MAX_SEARCH),
      scope: scope as "ACTIVE" | "HISTORY",
      offerBucket: offerBucket as "" | "AWAITING_OFFER" | "OFFER_OPEN" | "OFFER_ACCEPTED",
      awardingUniversityId,
      programmeId,
      counsellorId,
      intakeId,
      selectedFrom: asDate(input.selectedFrom),
      selectedTo: asDate(input.selectedTo),
    };
  });

export const admissionCounsellorDiscussionSaveSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    interestLevel: z
      .union([z.string(), z.null()])
      .optional()
      .transform((value) =>
        value === undefined ? undefined : canonicalDiscussionInterest(value),
      ),
    concerns: absentOrTrimmed(4000),
    recommendation: absentOrTrimmed(4000),
    nextActionNotes: absentOrTrimmed(4000),
    remarks: absentOrTrimmed(4000),
    scheduledAt: z
      .string()
      .trim()
      .nullable()
      .optional()
      .refine((value) => value == null || value === "" || Number.isFinite(Date.parse(value)), {
        message: "Enter a valid schedule date and time.",
      }),
    meetingMode: discussionMeetingModeSchema,
    meetingLink: absentOrTrimmed(2000),
    meetingVenue: absentOrTrimmed(2000),
    cancel: z.boolean().optional().default(false),
    complete: z.boolean().optional().default(false),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.complete && value.cancel) {
      ctx.addIssue({
        code: "custom",
        path: ["complete"],
        message: "Cannot complete and cancel in the same save.",
      });
    }
    if (value.complete && !isCanonicalDiscussionInterest(value.interestLevel)) {
      ctx.addIssue({
        code: "custom",
        path: ["interestLevel"],
        message: "Select High, Medium, or Low to complete counsellor discussion.",
      });
    }
    const scheduled = value.scheduledAt?.trim();
    if (scheduled && !value.cancel && !value.complete && !Number.isFinite(Date.parse(scheduled))) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduledAt"],
        message: "Enter a valid schedule date and time.",
      });
    }
  });

export const admissionFeeDiscussionSaveSchema = z
  .object({
    applicationId: z.string().uuid("Select a valid application."),
    proposedAmount: z.preprocess(
      (value) => (value === "" || value == null ? null : value),
      z.coerce.number().nonnegative().nullable().optional(),
    ),
    agreedAmount: z.preprocess(
      (value) => (value === "" || value == null ? null : value),
      z.coerce.number().nonnegative().nullable().optional(),
    ),
    currencyCode: z
      .string()
      .trim()
      .length(3, "Currency must be a 3-letter code.")
      .optional()
      .default("INR"),
    scholarshipNotes: optionalTrimmed(4000),
    paymentPlanNotes: optionalTrimmed(4000),
    interestLevel: z
      .union([z.enum(ADMISSION_DISCUSSION_INTEREST_LEVELS), z.literal(""), z.null()])
      .optional()
      .transform((value) => {
        if (value === undefined) return undefined;
        if (value === "" || value === null) return null;
        return value;
      }),
    remarks: absentOrTrimmed(4000),
    scheduledAt: z
      .string()
      .trim()
      .nullable()
      .optional()
      .refine((value) => value == null || value === "" || Number.isFinite(Date.parse(value)), {
        message: "Enter a valid schedule date and time.",
      }),
    meetingMode: discussionMeetingModeSchema,
    meetingLink: absentOrTrimmed(2000),
    meetingVenue: absentOrTrimmed(2000),
    cancel: z.boolean().optional().default(false),
    complete: z.boolean().optional().default(false),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.complete && value.cancel) {
      ctx.addIssue({
        code: "custom",
        path: ["complete"],
        message: "Cannot complete and cancel in the same save.",
      });
    }
    if (value.complete && (value.agreedAmount == null || Number.isNaN(value.agreedAmount))) {
      ctx.addIssue({
        code: "custom",
        path: ["agreedAmount"],
        message: "Agreed amount is required to complete fee discussion.",
      });
    }
  });

// ---------------------------------------------------------------------------
// CRM Operations: Follow-up lifecycle + Calls + Tasks + Work Queue
// ---------------------------------------------------------------------------

export const admissionLeadScheduledFollowupInputSchema = z
  .object({
    leadId: z.string().uuid("Select a valid lead."),
    followUpType: z.enum(ADMISSION_LEAD_FOLLOWUP_TYPES),
    summary: requiredTrimmed(1000, "Summary"),
    dueAt: z.string().min(1, "Due date/time is required.").refine(
      (value) => Number.isFinite(Date.parse(value)),
      "Enter a valid due date and time.",
    ),
    clientRequestId: optionalTrimmed(128),
  })
  .strict();

export const admissionLeadFollowupCompleteSchema = z
  .object({
    id: z.string().uuid("Select a valid follow-up."),
    outcome: optionalTrimmed(500),
    remarks: optionalTrimmed(1000),
  })
  .strict();

export const admissionLeadFollowupRescheduleSchema = z
  .object({
    id: z.string().uuid("Select a valid follow-up."),
    dueAt: z.string().min(1, "Due date/time is required.").refine(
      (value) => Number.isFinite(Date.parse(value)),
      "Enter a valid due date and time.",
    ),
  })
  .strict();

export const admissionLeadFollowupCancelSchema = z
  .object({
    id: z.string().uuid("Select a valid follow-up."),
    reason: requiredTrimmed(1000, "Reason"),
  })
  .strict();

export const admissionLeadCallLogSchema = z
  .object({
    leadId: z.string().uuid("Select a valid lead."),
    outcome: z.enum(ADMISSION_LEAD_CALL_OUTCOMES),
    calledAt: optionalDateTime,
    durationSeconds: z
      .union([z.coerce.number().int().min(0).max(86400), z.literal(""), z.null()])
      .optional()
      .transform((value) => (value === "" || value == null ? null : value)),
    remarks: optionalTrimmed(1000),
    createFollowupAfterCall: z
      .union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("on"), z.literal("")])
      .optional()
      .transform((value) => value === true || value === "true" || value === "on"),
    followupDueAt: optionalDateTime,
    followupSummary: optionalTrimmed(1000),
    clientRequestId: optionalTrimmed(128),
  })
  .strict()
  .superRefine((value, ctx) => {
    const needsFollowup =
      value.createFollowupAfterCall ||
      value.outcome === "CALLBACK_REQUESTED" ||
      value.outcome === "FOLLOW_UP_REQUIRED";
    if (needsFollowup && !value.followupDueAt) {
      ctx.addIssue({
        code: "custom",
        path: ["followupDueAt"],
        message: "Follow-up due date/time is required for this call outcome.",
      });
    }
  });

export const admissionLeadCallsListForLeadSchema = z
  .object({ leadId: z.string().uuid("Select a valid lead.") })
  .strict();

export const admissionCrmTaskInputSchema = z
  .object({
    leadId: optionalUuid,
    title: requiredTrimmed(200, "Title"),
    description: optionalTrimmed(2000),
    assignedToUserId: z.string().uuid("Select a valid assignee.").optional(),
    dueAt: optionalDateTime,
    clientRequestId: optionalTrimmed(128),
  })
  .strict();

export const admissionCrmTaskUpdateSchema = z
  .object({
    id: z.string().uuid("Select a valid task."),
    title: requiredTrimmed(200, "Title"),
    description: optionalTrimmed(2000),
    dueAt: optionalDateTime,
  })
  .strict();

export const admissionCrmTaskStatusSchema = z
  .object({
    id: z.string().uuid("Select a valid task."),
    status: z.enum(ADMISSION_CRM_TASK_STATUSES),
  })
  .strict();

export const admissionCrmTaskReassignSchema = z
  .object({
    id: z.string().uuid("Select a valid task."),
    assignedToUserId: z.string().uuid("Select a valid assignee."),
  })
  .strict();

export const admissionCrmTaskIdSchema = z
  .object({ id: z.string().uuid("Select a valid task.") })
  .strict();

export const admissionCrmTaskListQuerySchema = z
  .object({
    scope: z.unknown().optional(),
    status: z.unknown().optional(),
    leadId: z.unknown().optional(),
  })
  .transform((input) => {
    const scope =
      typeof input.scope === "string" &&
      (ADMISSION_WORK_QUEUE_SCOPES as readonly string[]).includes(input.scope)
        ? input.scope
        : "MY";
    const status =
      typeof input.status === "string" &&
      (ADMISSION_CRM_TASK_STATUSES as readonly string[]).includes(input.status)
        ? input.status
        : "ALL";
    const leadId =
      typeof input.leadId === "string" && z.string().uuid().safeParse(input.leadId).success
        ? input.leadId
        : "";
    return { scope: scope as "MY" | "TEAM", status, leadId };
  });

function parseCsvList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((part) => String(part).split(",")).map((part) => part.trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value.split(",").map((part) => part.trim()).filter(Boolean);
  }
  return [];
}

/** Dedicated Calls / Activities list query (multi counsellor + outcome + date + search). */
export const admissionCallsListQuerySchema = z
  .object({
    scope: z.unknown().optional(),
    counsellorIds: z.unknown().optional(),
    counsellorId: z.unknown().optional(), // legacy single
    outcomes: z.unknown().optional(),
    status: z.unknown().optional(), // legacy single outcome
    datePreset: z.unknown().optional(),
    dateFrom: z.unknown().optional(),
    dateTo: z.unknown().optional(),
    search: z.unknown().optional(),
    programmeId: z.unknown().optional(),
    page: z.unknown().optional(),
    pageSize: z.unknown().optional(),
  })
  .transform((input) => {
    const scope =
      typeof input.scope === "string" &&
      (ADMISSION_WORK_QUEUE_SCOPES as readonly string[]).includes(input.scope)
        ? (input.scope as "MY" | "TEAM")
        : "MY";

    const counsellorRaw = [
      ...parseCsvList(input.counsellorIds),
      ...(typeof input.counsellorId === "string" ? [input.counsellorId] : []),
    ];
    const counsellorIds = [...new Set(counsellorRaw)].filter(
      (id) => z.string().uuid().safeParse(id).success,
    );

    const outcomeRaw = [
      ...parseCsvList(input.outcomes),
      ...(typeof input.status === "string" && input.status !== "ALL" ? [input.status] : []),
    ];
    const outcomes = [...new Set(outcomeRaw)].filter((value) =>
      (ADMISSION_LEAD_CALL_OUTCOMES as readonly string[]).includes(value),
    ) as AdmissionLeadCallOutcome[];

    const datePreset =
      typeof input.datePreset === "string" &&
      (ADMISSION_DATE_RANGE_PRESETS as readonly string[]).includes(input.datePreset)
        ? (input.datePreset as (typeof ADMISSION_DATE_RANGE_PRESETS)[number])
        : "LAST_30_DAYS";

    const dateFrom =
      typeof input.dateFrom === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.dateFrom)
        ? input.dateFrom
        : "";
    const dateTo =
      typeof input.dateTo === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.dateTo)
        ? input.dateTo
        : "";

    const search = typeof input.search === "string" ? input.search.trim().slice(0, 120) : "";
    const programmeId =
      typeof input.programmeId === "string" &&
      z.string().uuid().safeParse(input.programmeId).success
        ? input.programmeId
        : "";

    const pageRaw = Number(input.page ?? 1);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
    const pageSizeRaw = Number(input.pageSize ?? 25);
    const pageSize = [25, 50].includes(pageSizeRaw) ? pageSizeRaw : 25;

    return {
      scope,
      counsellorIds,
      outcomes,
      datePreset,
      dateFrom,
      dateTo,
      search,
      programmeId,
      page,
      pageSize,
    };
  });

export const admissionWorkQueueQuerySchema = z
  .object({
    scope: z.unknown().optional(),
    bucket: z.unknown().optional(),
    counsellorId: z.unknown().optional(),
    programmeId: z.unknown().optional(),
    activityType: z.unknown().optional(),
    status: z.unknown().optional(),
    date: z.unknown().optional(),
  })
  .transform((input) => {
    const scope =
      typeof input.scope === "string" &&
      (ADMISSION_WORK_QUEUE_SCOPES as readonly string[]).includes(input.scope)
        ? input.scope
        : "MY";
    const bucket =
      typeof input.bucket === "string" &&
      (ADMISSION_WORK_QUEUE_BUCKETS as readonly string[]).includes(input.bucket)
        ? input.bucket
        : "TODAY";
    const counsellorId =
      typeof input.counsellorId === "string" &&
      z.string().uuid().safeParse(input.counsellorId).success
        ? input.counsellorId
        : "";
    const programmeId =
      typeof input.programmeId === "string" &&
      z.string().uuid().safeParse(input.programmeId).success
        ? input.programmeId
        : "";
    const activityType =
      typeof input.activityType === "string" &&
      (ADMISSION_WORK_QUEUE_ACTIVITY_TYPES as readonly string[]).includes(input.activityType)
        ? input.activityType
        : "ALL";
    const status = typeof input.status === "string" ? input.status : "ALL";
    const date =
      typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : "";
    return {
      scope: scope as "MY" | "TEAM",
      bucket: bucket as "TODAY" | "OVERDUE" | "UPCOMING" | "COMPLETED",
      counsellorId,
      programmeId,
      activityType: activityType as "FOLLOW_UP" | "TASK" | "ALL",
      status,
      date,
    };
  });
