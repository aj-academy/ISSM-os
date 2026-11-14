import { z } from "zod";
import { isAppError } from "@/lib/errors/app-error";
import { safeWebsiteUrl } from "@/lib/placement/company-contact";
import { assertDriveSchedule } from "@/lib/placement/drive-lifecycle";
import {
  PLACEMENT_ASSESSMENT_MODES,
  PLACEMENT_ASSESSMENT_OUTCOMES,
  PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCES,
  PLACEMENT_ASSESSMENT_SCORING_MODES,
  PLACEMENT_ASSESSMENT_STATUSES,
  PLACEMENT_ASSESSMENT_TYPES,
  PLACEMENT_ATTENDANCE_STATUSES,
  PLACEMENT_COMPANY_STATUSES,
  PLACEMENT_DRIVE_STATUSES,
  PLACEMENT_EMPLOYMENT_TYPES,
  PLACEMENT_FINAL_SELECTION_RESULT_STATUSES,
  PLACEMENT_FINAL_SELECTION_STATUSES,
  PLACEMENT_INTERVIEW_MODES,
  PLACEMENT_INTERVIEW_PANELIST_TYPES,
  PLACEMENT_INTERVIEW_RECOMMENDATIONS,
  PLACEMENT_INTERVIEW_SESSION_STATUSES,
  PLACEMENT_NOT_JOINED_REASONS,
  PLACEMENT_OFFER_DECLINE_REASON_CODES,
  PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCES,
  PLACEMENT_OFFER_EMPLOYMENT_TYPES,
  PLACEMENT_OFFER_STATUSES,
  PLACEMENT_REGISTRATION_STATUSES,
  PLACEMENT_SELECTION_CANDIDATE_SOURCES,
  PLACEMENT_SELECTION_DECISIONS,
  PLACEMENT_SELECTION_STAGE_MODES,
  PLACEMENT_SELECTION_STAGE_STATUSES,
  PLACEMENT_SELECTION_STAGE_TYPES,
  PLACEMENT_APPLICATION_AUDIENCES,
  PLACEMENT_WORK_MODES,
} from "@/types/placement";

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

const optionalWebsite = optionalTrimmed(300).refine(
  (value) => value === null || safeWebsiteUrl(value) !== null,
  "Enter a valid website URL.",
);

export const companyInputSchema = z.object({
  companyName: trimmed(2, 160),
  industry: optionalTrimmed(80),
  website: optionalWebsite,
  companyAddress: optionalTrimmed(500),
  status: z.enum(PLACEMENT_COMPANY_STATUSES).default("ACTIVE"),
  contactPersonName: optionalTrimmed(160),
  contactPersonRole: optionalTrimmed(80),
  contactPersonEmail: optionalEmail,
  contactPersonMobile: optionalTrimmed(20),
  internalNotes: optionalTrimmed(2000),
});

export const companyStatusSchema = z.object({
  id: z.string().uuid("Select a valid company."),
  status: z.enum(PLACEMENT_COMPANY_STATUSES),
});

const optionalInstant = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => {
    if (value === null) return true;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return true;
    return !Number.isNaN(Date.parse(value));
  }, "Enter a valid date and time.");

const requiredInstant = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value.length > 0, "Enter a valid date and time.")
  .refine((value) => {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return true;
    return !Number.isNaN(Date.parse(value));
  }, "Enter a valid date and time.");

const optionalRating = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim().length === 0) return null;
    const parsed = typeof value === "number" ? value : Number(value);
    return parsed;
  })
  .refine(
    (value) => value === null || (Number.isInteger(value) && value >= 1 && value <= 5),
    "Rating must be a whole number from 1 to 5.",
  );

const optionalMoney = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim().length === 0) return null;
    const parsed = typeof value === "number" ? value : Number(value);
    return parsed;
  })
  .refine((value) => value === null || (Number.isFinite(value) && value >= 0), "Enter a non-negative amount.");

export const driveInputSchema = z
  .object({
    companyId: z.string().uuid("Select a company."),
    title: trimmed(2, 160),
    jobRole: trimmed(2, 160),
    jobDescription: optionalTrimmed(4000),
    jdSource: z.enum(["TYPED", "PDF"]).default("TYPED"),
    employmentType: z.enum(PLACEMENT_EMPLOYMENT_TYPES),
    ctcMin: optionalMoney,
    ctcMax: optionalMoney,
    ctcCurrency: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim().toUpperCase() ?? "";
        return next.length === 0 ? "INR" : next;
      })
      .refine((value) => value === "INR", "Currency must be INR."),
    jobLocation: trimmed(2, 160),
    workMode: z.enum(PLACEMENT_WORK_MODES),
    applicationAudience: z.enum(PLACEMENT_APPLICATION_AUDIENCES).default("RESTRICTED"),
    applicationMethod: z.enum(["ISSM", "COMPANY_FORM"]).default("ISSM"),
    companyApplicationUrl: optionalTrimmed(2000),
    registrationOpensAt: optionalInstant,
    registrationDeadline: optionalInstant,
    driveStartAt: optionalInstant,
    driveEndAt: optionalInstant,
    internalNotes: optionalTrimmed(2000),
  })
  .superRefine((data, ctx) => {
    if (data.applicationMethod === "COMPANY_FORM") {
      const url = String(data.companyApplicationUrl ?? "").trim();
      if (!url) {
        ctx.addIssue({
          code: "custom",
          path: ["companyApplicationUrl"],
          message: "Enter the company application form URL.",
        });
      } else {
        const lower = url.toLowerCase();
        if (
          lower.startsWith("javascript:") ||
          lower.startsWith("data:") ||
          lower.startsWith("file:") ||
          lower.startsWith("vbscript:")
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["companyApplicationUrl"],
            message: "Enter an http or https company form URL.",
          });
        } else {
          try {
            const parsed = new URL(url);
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
              ctx.addIssue({
                code: "custom",
                path: ["companyApplicationUrl"],
                message: "Enter an http or https company form URL.",
              });
            }
          } catch {
            ctx.addIssue({
              code: "custom",
              path: ["companyApplicationUrl"],
              message: "Enter a valid company application form URL.",
            });
          }
        }
      }
    }
    if (data.ctcMin !== null && data.ctcMax !== null && data.ctcMax < data.ctcMin) {
      ctx.addIssue({
        code: "custom",
        path: ["ctcMax"],
        message: "Maximum CTC cannot be less than minimum CTC.",
      });
    }
    try {
      assertDriveSchedule({
        registrationOpensAt: data.registrationOpensAt,
        registrationDeadline: data.registrationDeadline,
        driveStartAt: data.driveStartAt,
        driveEndAt: data.driveEndAt,
      });
    } catch (error) {
      if (isAppError(error) && error.fieldErrors) {
        for (const [path, message] of Object.entries(error.fieldErrors)) {
          ctx.addIssue({ code: "custom", path: [path], message });
        }
      } else {
        ctx.addIssue({
          code: "custom",
          path: ["registrationDeadline"],
          message: isAppError(error) ? error.safeMessage : "Invalid drive dates.",
        });
      }
    }
  });

export const driveTransitionSchema = z.object({
  id: z.string().uuid("Select a valid drive."),
  expectedStatus: z.enum(PLACEMENT_DRIVE_STATUSES),
});

export const driveCancelSchema = driveTransitionSchema.extend({
  reason: trimmed(3, 500),
});

const uuidList = z.preprocess((value) => {
  if (value == null || value === "") return [];
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string" && item.trim().length > 0);
  if (typeof value === "string") return [value];
  return [];
}, z.array(z.string().uuid("Select a valid academic record.")));

export const eligibilityRuleInputSchema = z.object({
  driveId: z.string().uuid("Select a valid drive."),
  programmeIds: uuidList,
  batchIds: uuidList,
  semesterIds: uuidList,
  sectionIds: uuidList,
  specializationIds: uuidList,
});

export const eligibilityGenerateSchema = z.object({
  driveId: z.string().uuid("Select a valid drive."),
});

export const registrationResponseSchema = z.object({
  driveId: z.string().uuid("Select a valid drive."),
  response: z.enum(PLACEMENT_REGISTRATION_STATUSES),
});

export const attendanceMarkSchema = z.object({
  driveId: z.string().uuid("Select a valid drive."),
  studentId: z.string().uuid("Select a valid student."),
  status: z.enum(PLACEMENT_ATTENDANCE_STATUSES),
  reason: optionalTrimmed(500),
  remarks: optionalTrimmed(2000),
});

const optionalMarks = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim().length === 0) return null;
    const parsed = typeof value === "number" ? value : Number(value);
    return parsed;
  })
  .refine(
    (value) => value === null || (Number.isFinite(value) && value >= 0),
    "Enter a non-negative marks value.",
  );

export const assessmentInputSchema = z
  .object({
    driveId: z.string().uuid("Select a valid drive."),
    name: trimmed(2, 160),
    assessmentType: z.enum(PLACEMENT_ASSESSMENT_TYPES),
    assessmentMode: z.enum(PLACEMENT_ASSESSMENT_MODES),
    scoringMode: z.enum(PLACEMENT_ASSESSMENT_SCORING_MODES),
    scheduledAt: optionalInstant,
    maxMarks: optionalMarks,
    qualifyingMarks: optionalMarks,
    instructions: optionalTrimmed(4000),
  })
  .superRefine(refineAssessmentMarks);

function refineAssessmentMarks(
  data: {
    scoringMode: (typeof PLACEMENT_ASSESSMENT_SCORING_MODES)[number];
    maxMarks: number | null;
    qualifyingMarks: number | null;
  },
  ctx: z.RefinementCtx,
) {
  if (
    data.scoringMode === "NUMERIC" &&
    data.maxMarks !== null &&
    data.qualifyingMarks !== null &&
    data.qualifyingMarks > data.maxMarks
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["qualifyingMarks"],
      message: "Qualifying marks cannot exceed maximum marks.",
    });
  }
  if (data.scoringMode === "OUTCOME_ONLY") {
    if (data.maxMarks !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["maxMarks"],
        message: "Maximum marks are not used for outcome-only scoring.",
      });
    }
    if (data.qualifyingMarks !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["qualifyingMarks"],
        message: "Qualifying marks are not used for outcome-only scoring.",
      });
    }
  }
}

const assessmentFieldsSchema = z.object({
  name: trimmed(2, 160),
  assessmentType: z.enum(PLACEMENT_ASSESSMENT_TYPES),
  assessmentMode: z.enum(PLACEMENT_ASSESSMENT_MODES),
  scoringMode: z.enum(PLACEMENT_ASSESSMENT_SCORING_MODES),
  scheduledAt: optionalInstant,
  maxMarks: optionalMarks,
  qualifyingMarks: optionalMarks,
  instructions: optionalTrimmed(4000),
});

export const assessmentUpdateSchema = assessmentFieldsSchema
  .extend({
    id: z.string().uuid("Select a valid assessment."),
  })
  .superRefine(refineAssessmentMarks);

export const assessmentTransitionSchema = z.object({
  id: z.string().uuid("Select a valid assessment."),
  expectedStatus: z.enum(PLACEMENT_ASSESSMENT_STATUSES),
  nextStatus: z.enum(PLACEMENT_ASSESSMENT_STATUSES),
  reason: optionalTrimmed(500),
});

export const assessmentCancelSchema = assessmentTransitionSchema.extend({
  reason: trimmed(3, 500),
});

export const assessmentGenerateParticipantsSchema = z.object({
  assessmentId: z.string().uuid("Select a valid assessment."),
  source: z.enum(PLACEMENT_ASSESSMENT_PARTICIPANT_SOURCES),
});

export const assessmentResultUpsertSchema = z.object({
  assessmentId: z.string().uuid("Select a valid assessment."),
  studentId: z.string().uuid("Select a valid student."),
  score: optionalMarks,
  outcome: z.enum(PLACEMENT_ASSESSMENT_OUTCOMES),
  reason: optionalTrimmed(500),
});

export const assessmentResultImportRowSchema = z
  .object({
    registerNumber: optionalTrimmed(64),
    studentId: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim() ?? "";
        return next.length === 0 ? null : next;
      })
      .refine((value) => value === null || z.string().uuid().safeParse(value).success, "Invalid student id."),
    score: optionalMarks,
    outcome: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim().toUpperCase() ?? "";
        return next.length === 0 ? null : next;
      })
      .refine(
        (value) =>
          value === null || (PLACEMENT_ASSESSMENT_OUTCOMES as readonly string[]).includes(value),
        "Choose a valid outcome.",
      ),
  })
  .superRefine((data, ctx) => {
    if (!data.registerNumber && !data.studentId) {
      ctx.addIssue({
        code: "custom",
        path: ["registerNumber"],
        message: "Provide register_number or student_id.",
      });
    }
  });

const selectionStageFieldsSchema = z.object({
  stageType: z.enum(PLACEMENT_SELECTION_STAGE_TYPES),
  displayName: trimmed(2, 160),
  sequenceNo: z.coerce.number().int().min(1, "Sequence must be at least 1."),
  scheduledAt: optionalInstant,
  stageMode: z
    .enum(PLACEMENT_SELECTION_STAGE_MODES)
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform((value) => (value === "" || value == null ? null : value)),
  venue: optionalTrimmed(240),
  instructions: optionalTrimmed(4000),
});

export const selectionStageInputSchema = selectionStageFieldsSchema
  .extend({
    driveId: z.string().uuid("Select a valid drive."),
  })
  .superRefine((data, ctx) => {
    if (data.stageType === "OTHER" && data.displayName.trim().length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["displayName"],
        message: "Provide a company-specific display name for OTHER stages.",
      });
    }
  });

export const selectionStageUpdateSchema = selectionStageFieldsSchema
  .extend({
    id: z.string().uuid("Select a valid selection stage."),
  })
  .superRefine((data, ctx) => {
    if (data.stageType === "OTHER" && data.displayName.trim().length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["displayName"],
        message: "Provide a company-specific display name for OTHER stages.",
      });
    }
  });

export const selectionStageTransitionSchema = z.object({
  id: z.string().uuid("Select a valid selection stage."),
  expectedStatus: z.enum(PLACEMENT_SELECTION_STAGE_STATUSES),
  nextStatus: z.enum(PLACEMENT_SELECTION_STAGE_STATUSES),
  reason: optionalTrimmed(500),
});

export const selectionStageCancelSchema = selectionStageTransitionSchema.extend({
  reason: trimmed(3, 500),
});

export const selectionGenerateCandidatesSchema = z
  .object({
    stageId: z.string().uuid("Select a valid selection stage."),
    source: z.enum(PLACEMENT_SELECTION_CANDIDATE_SOURCES),
    sourceRefId: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim() ?? "";
        return next.length === 0 ? null : next;
      })
      .refine(
        (value) => value === null || z.string().uuid().safeParse(value).success,
        "Invalid source reference id.",
      ),
  })
  .superRefine((data, ctx) => {
    if (data.source === "ASSESSMENT_QUALIFIED" && !data.sourceRefId) {
      ctx.addIssue({
        code: "custom",
        path: ["sourceRefId"],
        message: "Choose a published assessment.",
      });
    }
  });

export const selectionDecisionUpsertSchema = z.object({
  stageId: z.string().uuid("Select a valid selection stage."),
  studentId: z.string().uuid("Select a valid student."),
  decision: z.enum(PLACEMENT_SELECTION_DECISIONS),
  remarks: optionalTrimmed(1000),
  reason: optionalTrimmed(500),
  gdGroupCode: optionalTrimmed(40),
  ensureCompanyShortlist: z
    .union([z.boolean(), z.string(), z.null()])
    .optional()
    .transform((value) => value === true || value === "true" || value === "on"),
});

export const selectionDecisionImportRowSchema = z
  .object({
    registerNumber: optionalTrimmed(64),
    studentId: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim() ?? "";
        return next.length === 0 ? null : next;
      })
      .refine(
        (value) => value === null || z.string().uuid().safeParse(value).success,
        "Invalid student id.",
      ),
    decision: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim().toUpperCase() ?? "";
        return next.length === 0 ? null : next;
      })
      .refine(
        (value) =>
          value === null || (PLACEMENT_SELECTION_DECISIONS as readonly string[]).includes(value),
        "Choose a valid decision.",
      ),
    gdGroupCode: optionalTrimmed(40),
    remarks: optionalTrimmed(1000),
  })
  .superRefine((data, ctx) => {
    if (!data.registerNumber && !data.studentId) {
      ctx.addIssue({
        code: "custom",
        path: ["registerNumber"],
        message: "Provide register_number or student_id.",
      });
    }
    if (!data.decision) {
      ctx.addIssue({
        code: "custom",
        path: ["decision"],
        message: "Provide a decision.",
      });
    }
  });

const interviewSessionWindowFields = {
  title: optionalTrimmed(160),
  startsAt: requiredInstant,
  endsAt: requiredInstant,
  mode: z.enum(PLACEMENT_INTERVIEW_MODES),
  venue: optionalTrimmed(240),
  meetingUrl: optionalTrimmed(500),
  joiningInstructions: optionalTrimmed(4000),
} as const;

function refineInterviewWindow(
  data: { startsAt: string; endsAt: string },
  ctx: z.RefinementCtx,
) {
  const start = Date.parse(data.startsAt);
  const end = Date.parse(data.endsAt);
  if (!Number.isNaN(start) && !Number.isNaN(end) && end <= start) {
    ctx.addIssue({
      code: "custom",
      path: ["endsAt"],
      message: "End time must be after start time.",
    });
  }
}

export const interviewSessionInputSchema = z
  .object({
    stageId: z.string().uuid("Select a valid selection stage."),
    ...interviewSessionWindowFields,
  })
  .superRefine(refineInterviewWindow);

export const interviewSessionUpdateSchema = z
  .object({
    id: z.string().uuid("Select a valid interview session."),
    ...interviewSessionWindowFields,
  })
  .superRefine(refineInterviewWindow);

export const interviewSessionTransitionSchema = z.object({
  id: z.string().uuid("Select a valid interview session."),
  expectedStatus: z.enum(PLACEMENT_INTERVIEW_SESSION_STATUSES),
  nextStatus: z.enum(PLACEMENT_INTERVIEW_SESSION_STATUSES),
  reason: optionalTrimmed(500),
});

export const interviewSessionCancelSchema = interviewSessionTransitionSchema.extend({
  nextStatus: z.literal("CANCELLED"),
  reason: trimmed(3, 500),
});

export const interviewPanelistUpsertSchema = z.object({
  sessionId: z.string().uuid("Select a valid interview session."),
  fullName: trimmed(2, 120),
  interviewerType: z.enum(PLACEMENT_INTERVIEW_PANELIST_TYPES),
  designation: optionalTrimmed(120),
  organization: optionalTrimmed(160),
  email: optionalEmail,
  phone: optionalTrimmed(32),
  sortOrder: z
    .union([z.string(), z.number(), z.null(), z.undefined()])
    .optional()
    .transform((value) => {
      if (value === null || value === undefined || value === "") return 1;
      const parsed = typeof value === "number" ? value : Number(value);
      return parsed;
    })
    .refine((value) => Number.isInteger(value) && value >= 1, "Sort order must be a positive whole number."),
});

export const interviewAppointmentScheduleSchema = z
  .object({
    sessionId: z.string().uuid("Select a valid interview session."),
    studentId: z.string().uuid("Select a valid student."),
    scheduledStartAt: optionalInstant,
    scheduledEndAt: optionalInstant,
    sequenceNo: z
      .union([z.string(), z.number(), z.null(), z.undefined()])
      .optional()
      .transform((value) => {
        if (value === null || value === undefined) return null;
        if (typeof value === "string" && value.trim().length === 0) return null;
        const parsed = typeof value === "number" ? value : Number(value);
        return parsed;
      })
      .refine(
        (value) => value === null || (Number.isInteger(value) && value >= 1),
        "Sequence must be a positive whole number.",
      ),
    operationalNotes: optionalTrimmed(2000),
  })
  .superRefine((data, ctx) => {
    if (data.scheduledStartAt && data.scheduledEndAt) {
      const start = Date.parse(data.scheduledStartAt);
      const end = Date.parse(data.scheduledEndAt);
      if (!Number.isNaN(start) && !Number.isNaN(end) && end <= start) {
        ctx.addIssue({
          code: "custom",
          path: ["scheduledEndAt"],
          message: "End time must be after start time.",
        });
      }
    }
  });

export const interviewAppointmentRescheduleSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  sessionId: z.string().uuid("Select a valid interview session."),
  reason: trimmed(3, 500),
  scheduledStartAt: optionalInstant,
  scheduledEndAt: optionalInstant,
});

export const interviewAppointmentCancelSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  reason: trimmed(3, 500),
});

export const interviewAttendanceMarkSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  status: z.enum(["COMPLETED", "NO_SHOW"]),
});

export const interviewAttendanceCorrectSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  status: z.enum(["COMPLETED", "NO_SHOW"]),
  reason: trimmed(3, 500),
});

export const finalSelectionTransitionSchema = z.object({
  id: z.string().uuid(),
  expectedStatus: z.enum(PLACEMENT_FINAL_SELECTION_STATUSES),
  nextStatus: z.enum(PLACEMENT_FINAL_SELECTION_STATUSES),
  reason: optionalTrimmed(500),
});

export const finalSelectionResultUpsertSchema = z.object({
  finalSelectionId: z.string().uuid(),
  studentId: z.string().uuid(),
  status: z.enum(PLACEMENT_FINAL_SELECTION_RESULT_STATUSES),
  selectedRole: optionalTrimmed(160),
  selectedLocation: optionalTrimmed(160),
  selectionDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : undefined)),
  remarks: optionalTrimmed(4000),
});

export const finalSelectionResultCorrectSchema = z.object({
  resultId: z.string().uuid(),
  status: z.enum(PLACEMENT_FINAL_SELECTION_RESULT_STATUSES),
  reason: z
    .string()
    .trim()
    .min(1, "Correction reason is required.")
    .max(500, "Correction reason is too long."),
  selectedRole: optionalTrimmed(160),
  selectedLocation: optionalTrimmed(160),
  selectionDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.")
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : undefined)),
  remarks: optionalTrimmed(4000),
});

export const interviewFeedbackUpsertSchema = z.object({
  appointmentId: z.string().uuid("Select a valid appointment."),
  overallRating: optionalRating,
  technicalRating: optionalRating,
  communicationRating: optionalRating,
  problemSolvingRating: optionalRating,
  domainRating: optionalRating,
  strengths: optionalTrimmed(2000),
  concerns: optionalTrimmed(2000),
  comments: optionalTrimmed(4000),
  recommendation: z.enum(PLACEMENT_INTERVIEW_RECOMMENDATIONS).default("NONE"),
  reason: optionalTrimmed(500),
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

// ---------------------------------------------------------------------------
// Phase 10 — Placement Offer schemas
// ---------------------------------------------------------------------------

const optionalNonNegNumber = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim().length === 0) return null;
    const parsed = typeof value === "number" ? value : Number(value);
    return parsed;
  })
  .refine(
    (value) => value === null || (Number.isFinite(value) && value >= 0),
    "Enter a non-negative amount.",
  );

const optionalDate = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine(
    (value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value),
    "Enter a valid date (YYYY-MM-DD).",
  );

const optionalTimestamptz = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim() ?? "";
    return next.length === 0 ? null : next;
  })
  .refine((value) => {
    if (value === null) return true;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?/.test(value)) return true;
    return !Number.isNaN(Date.parse(value));
  }, "Enter a valid date and time.");

const offerTermsFields = {
  offeredRole: optionalTrimmed(160),
  offeredLocation: optionalTrimmed(160),
  employmentType: z.enum(PLACEMENT_OFFER_EMPLOYMENT_TYPES),
  annualCtc: optionalNonNegNumber,
  fixedCompensation: optionalNonNegNumber,
  variableCompensation: optionalNonNegNumber,
  stipend: optionalNonNegNumber,
  offerDate: optionalDate,
  acceptanceDeadline: optionalTimestamptz,
  expectedJoiningDate: optionalDate,
  offerLetterReference: optionalTrimmed(500),
  staffRemarks: optionalTrimmed(4000),
};

export const offerCreateSchema = z.object({
  finalSelectionResultId: z.string().uuid("Select a valid final selection result."),
  ...offerTermsFields,
});

export const offerUpdateDraftSchema = z.object({
  offerId: z.string().uuid("Select a valid offer."),
  ...offerTermsFields,
});

export const offerTransitionSchema = z.object({
  id: z.string().uuid("Select a valid offer."),
  expectedStatus: z.enum(PLACEMENT_OFFER_STATUSES),
  nextStatus: z.enum(PLACEMENT_OFFER_STATUSES),
  reason: optionalTrimmed(500),
});

export const offerCorrectSchema = z.object({
  offerId: z.string().uuid("Select a valid offer."),
  ...offerTermsFields,
  reason: z
    .string()
    .trim()
    .min(1, "Correction reason is required.")
    .max(500, "Correction reason is too long."),
});

export const offerDeclineSchema = z
  .object({
    offerId: z.string().uuid("Select a valid offer."),
    declineReasonCode: z.enum(PLACEMENT_OFFER_DECLINE_REASON_CODES),
    declineReasonText: optionalTrimmed(1000),
  })
  .superRefine((data, ctx) => {
    if (data.declineReasonCode === "OTHER" && !data.declineReasonText) {
      ctx.addIssue({
        code: "custom",
        path: ["declineReasonText"],
        message: "Explain your reason when selecting 'Other'.",
      });
    }
  });

/** Placement Admin records Accepted / Declined with confirmation metadata. */
export const offerStaffDecisionSchema = z
  .object({
    offerId: z.string().uuid("Select a valid offer."),
    decision: z.enum(["ACCEPTED", "DECLINED"]),
    decisionDate: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim() ?? "";
        return next.length === 0 ? null : next;
      })
      .refine(
        (value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value),
        "Enter a valid decision date (YYYY-MM-DD).",
      ),
    confirmationSource: z.enum(PLACEMENT_OFFER_DECISION_CONFIRMATION_SOURCES),
    confirmationReference: optionalTrimmed(500),
    decisionNotes: optionalTrimmed(2000),
    declineReasonCode: z.enum(PLACEMENT_OFFER_DECLINE_REASON_CODES).optional().nullable(),
    declineReasonText: optionalTrimmed(1000),
  })
  .superRefine((data, ctx) => {
    if (data.decision === "DECLINED") {
      if (!data.declineReasonCode) {
        ctx.addIssue({
          code: "custom",
          path: ["declineReasonCode"],
          message: "Select a decline reason.",
        });
      }
      if (data.declineReasonCode === "OTHER" && !data.declineReasonText) {
        ctx.addIssue({
          code: "custom",
          path: ["declineReasonText"],
          message: "Explain your reason when selecting 'Other'.",
        });
      }
    }
  });

// ---------------------------------------------------------------------------
// Phase 11 — Placement Joining schemas
// ---------------------------------------------------------------------------

export const joiningCreateSchema = z.object({
  offerId: z.string().uuid("Select a valid offer."),
});

export const joiningUpdateAwaitingSchema = z.object({
  joiningId: z.string().uuid("Select a valid joining record."),
  employeeId: optionalTrimmed(160),
  joiningReference: optionalTrimmed(500),
  remarks: optionalTrimmed(4000),
});

export const joiningFinalizeJoinedSchema = z.object({
  joiningId: z.string().uuid("Select a valid joining record."),
  actualJoiningDate: z
    .string()
    .trim()
    .min(1, "Actual joining date is required.")
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date (YYYY-MM-DD)."),
});

export const joiningFinalizeNotJoinedSchema = z
  .object({
    joiningId: z.string().uuid("Select a valid joining record."),
    notJoinedReason: z.enum(PLACEMENT_NOT_JOINED_REASONS),
    notJoinedReasonText: optionalTrimmed(1000),
  })
  .superRefine((data, ctx) => {
    if (data.notJoinedReason === "OTHER" && !data.notJoinedReasonText) {
      ctx.addIssue({
        code: "custom",
        path: ["notJoinedReasonText"],
        message: "Explain your reason when selecting 'Other'.",
      });
    }
  });

export const joiningCorrectSchema = z
  .object({
    joiningId: z.string().uuid("Select a valid joining record."),
    status: z.enum(["JOINED", "NOT_JOINED"] as const),
    actualJoiningDate: optionalDate,
    employeeId: optionalTrimmed(160),
    joiningReference: optionalTrimmed(500),
    remarks: optionalTrimmed(4000),
    notJoinedReason: z.enum(PLACEMENT_NOT_JOINED_REASONS).optional().nullable(),
    notJoinedReasonText: optionalTrimmed(1000),
    reason: z
      .string()
      .trim()
      .min(1, "Correction reason is required.")
      .max(500, "Correction reason is too long."),
  })
  .superRefine((data, ctx) => {
    if (data.status === "JOINED" && !data.actualJoiningDate) {
      ctx.addIssue({
        code: "custom",
        path: ["actualJoiningDate"],
        message: "Actual joining date is required when status is Joined.",
      });
    }
    if (data.status === "NOT_JOINED" && !data.notJoinedReason) {
      ctx.addIssue({
        code: "custom",
        path: ["notJoinedReason"],
        message: "Not-joined reason is required.",
      });
    }
    if (
      data.status === "NOT_JOINED" &&
      data.notJoinedReason === "OTHER" &&
      !data.notJoinedReasonText
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["notJoinedReasonText"],
        message: "Explain your reason when selecting 'Other'.",
      });
    }
  });
