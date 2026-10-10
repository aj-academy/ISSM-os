import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionConfirmationIdSchema,
  handoverConfirmSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsConfirmationManager,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { getOfferingAcademicMapping } from "@/server/services/admissions/academic-handover-mapping";
import { resolveApplicantIdentity } from "@/server/services/admissions/student-identity";
import { provisionAuthUser } from "@/server/services/user-provisioning/provision";
import { admissionNumberToRegisterNumber } from "@/lib/admissions/student-identity-match";
import type {
  AdmissionApplicationHandoverPanel,
  AdmissionHandoverReconciliation,
  AdmissionIdentityResolution,
  AdmissionStudentHandover,
  AdmissionStudentHandoverBlocker,
  AdmissionStudentHandoverEvent,
  AdmissionStudentHandoverReadiness,
  AdmissionStudentHandoverStatus,
} from "@/types/admissions";
import { admissionApplicantDisplayName } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

export { admissionNumberToRegisterNumber } from "@/lib/admissions/student-identity-match";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapWriteError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Confirmation was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    const cleaned =
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") ||
      "Please check the submitted information.";
    throw new AppError("VALIDATION_ERROR", cleaned);
  }
  logger.error("Admissions student handover mutation failed", {
    code: error?.code ?? "UNKNOWN",
  });
  throw new AppError("INTERNAL_ERROR");
}

function emptyReadiness(
  partial: Partial<AdmissionStudentHandoverReadiness> = {},
): AdmissionStudentHandoverReadiness {
  return {
    confirmationConfirmed: false,
    confirmationId: null,
    admissionNumber: null,
    applicantId: null,
    applicantEmail: null,
    applicantMobile: null,
    linkedUserId: null,
    programmeOfferingId: null,
    programmeId: null,
    institutionId: null,
    existingStudentLikely: false,
    ready: false,
    summary: "Admission must be CONFIRMED before student handover.",
    identityNotes: [],
    blockers: [
      {
        code: "CONFIRMATION_NOT_CONFIRMED",
        message: "Admission must be CONFIRMED before student handover.",
      },
    ],
    identity: null,
    mappingPresent: false,
    mappingId: null,
    handover: null,
    handoverStatus: null,
    registerNumberPreview: null,
    canExecute: false,
    reconciliation: null,
    ...partial,
  };
}

function buildReconciliation(
  handover: AdmissionStudentHandover | null,
  options?: { canManage?: boolean; blocked?: boolean },
): AdmissionHandoverReconciliation | null {
  if (!handover) {
    return {
      handoverStatus: null,
      userState: "NOT_CREATED",
      studentProfileState: "NOT_CREATED",
      academicEnrollmentState: "NOT_CREATED",
      resolvedUserId: null,
      userId: null,
      studentProfileId: null,
      academicEnrollmentId: null,
      failureCode: null,
      failureReason: null,
      attemptCount: 0,
      lastAttemptAt: null,
      canRetry: false,
    };
  }

  const retryableStatus =
    handover.status === "PENDING" ||
    handover.status === "FAILED" ||
    handover.status === "NEEDS_RETRY";

  return {
    handoverStatus: handover.status,
    userState: handover.user_id
      ? "LINKED"
      : handover.resolved_user_id
        ? "CREATED"
        : "NOT_CREATED",
    studentProfileState: handover.student_profile_id ? "CREATED" : "NOT_CREATED",
    academicEnrollmentState: handover.academic_enrollment_id ? "CREATED" : "NOT_CREATED",
    resolvedUserId: handover.resolved_user_id,
    userId: handover.user_id,
    studentProfileId: handover.student_profile_id,
    academicEnrollmentId: handover.academic_enrollment_id,
    failureCode: handover.failure_code,
    failureReason: handover.failure_reason,
    attemptCount: handover.attempt_count ?? 0,
    lastAttemptAt: handover.last_attempt_at,
    canRetry:
      !!options?.canManage &&
      !options.blocked &&
      handover.status !== "COMPLETED" &&
      handover.status !== "NEEDS_REVIEW" &&
      retryableStatus,
  };
}

async function writeHandoverEvent(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    handoverId: string;
    eventType: string;
    reason?: string | null;
    remarks?: string | null;
    performedBy: string;
  },
) {
  const { error } = await supabase.from("admission_student_handover_events").insert({
    institution_id: input.institutionId,
    handover_id: input.handoverId,
    event_type: input.eventType,
    reason: input.reason ?? null,
    remarks: input.remarks ?? null,
    performed_by: input.performedBy,
  });
  if (error) {
    logger.error("Failed to write handover event", { code: error.code });
  }
}

async function markHandoverNeedsRetry(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    handoverId: string;
    failureCode: string;
    failureReason: string;
    actorUserId: string;
    resolvedUserId?: string | null;
    userId?: string | null;
    status?: "NEEDS_RETRY" | "FAILED" | "NEEDS_REVIEW";
  },
) {
  const patch: Record<string, unknown> = {
    status: input.status ?? "NEEDS_RETRY",
    failure_code: input.failureCode,
    failure_reason: input.failureReason,
    failed_at: new Date().toISOString(),
    last_attempt_at: new Date().toISOString(),
    updated_by: input.actorUserId,
  };
  if (input.resolvedUserId) {
    patch.resolved_user_id = input.resolvedUserId;
  }
  if (input.userId) {
    patch.user_id = input.userId;
    patch.resolved_user_id = input.resolvedUserId ?? input.userId;
  }

  await supabase
    .from("admission_student_handovers")
    .update(patch)
    .eq("id", input.handoverId)
    .eq("institution_id", input.institutionId);

  await writeHandoverEvent(supabase, {
    institutionId: input.institutionId,
    handoverId: input.handoverId,
    eventType: "HANDOVER_FAILED",
    reason: input.failureCode,
    remarks: input.failureReason,
    performedBy: input.actorUserId,
  });

  const alertStatus = (input.status ?? "NEEDS_RETRY") as "FAILED" | "NEEDS_REVIEW" | "NEEDS_RETRY";
  if (alertStatus === "FAILED" || alertStatus === "NEEDS_REVIEW") {
    try {
      const { notifyStaffHandoverNeedsAttention } = await import(
        "@/server/services/admissions/communications/staff-operational-alerts"
      );
      await notifyStaffHandoverNeedsAttention({
        institutionId: input.institutionId,
        handoverId: input.handoverId,
        status: alertStatus,
        failureCode: input.failureCode,
      });
    } catch {
      // Alert is best-effort; never block handover status write.
    }
  }
}

export async function getStudentHandover(
  confirmationId: string,
): Promise<{
  handover: AdmissionStudentHandover | null;
  events: AdmissionStudentHandoverEvent[];
}> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  parseOrThrow(admissionConfirmationIdSchema, { id: confirmationId });
  const supabase = await createAuthenticatedServerClient();

  const { data: handover, error } = await supabase
    .from("admission_student_handovers")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("admission_confirmation_id", confirmationId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");

  if (!handover) {
    return { handover: null, events: [] };
  }

  const { data: events, error: eventsError } = await supabase
    .from("admission_student_handover_events")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("handover_id", handover.id)
    .order("performed_at", { ascending: false });
  if (eventsError) throw new AppError("INTERNAL_ERROR");

  return {
    handover: handover as AdmissionStudentHandover,
    events: (events ?? []) as AdmissionStudentHandoverEvent[],
  };
}

export async function listStudentHandoversByConfirmation(
  confirmationId: string,
): Promise<AdmissionStudentHandover[]> {
  const { handover } = await getStudentHandover(confirmationId);
  return handover ? [handover] : [];
}

export async function getStudentHandoverReadiness(
  confirmationId: string,
): Promise<AdmissionStudentHandoverReadiness> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  parseOrThrow(admissionConfirmationIdSchema, { id: confirmationId });
  const supabase = await createAuthenticatedServerClient();

  const { data: confirmation, error } = await supabase
    .from("admission_confirmations")
    .select(
      `
      id,
      institution_id,
      status,
      admission_number,
      applicant_id,
      application_id,
      admission_program_offering_id,
      awarding_university_id,
      admission_applicants!admission_confirmations_applicant_id_fkey!inner (
        id, email, mobile, user_id, first_name, middle_name, last_name
      ),
      admission_program_offerings!admission_confirmations_admission_program_offering_id_fkey (
        id, programme_id
      )
    `,
    )
    .eq("id", confirmationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!confirmation) throw new AppError("NOT_FOUND", "Confirmation was not found.");

  const applicantRaw = confirmation.admission_applicants as
    | {
        id: string;
        email: string;
        mobile: string;
        user_id: string | null;
        first_name: string;
        middle_name: string | null;
        last_name: string;
      }
    | {
        id: string;
        email: string;
        mobile: string;
        user_id: string | null;
        first_name: string;
        middle_name: string | null;
        last_name: string;
      }[]
    | null;
  const applicant = Array.isArray(applicantRaw) ? (applicantRaw[0] ?? null) : applicantRaw;
  const offeringRaw = confirmation.admission_program_offerings as
    | { id: string; programme_id: string }
    | { id: string; programme_id: string }[]
    | null;
  const offering = Array.isArray(offeringRaw) ? (offeringRaw[0] ?? null) : offeringRaw;

  const confirmationConfirmed = confirmation.status === "CONFIRMED";
  const blockers: AdmissionStudentHandoverBlocker[] = [];
  const identityNotes: string[] = [];

  if (!confirmationConfirmed) {
    blockers.push({
      code: "CONFIRMATION_NOT_CONFIRMED",
      message: "Admission must be CONFIRMED before student handover.",
    });
  }
  if (!applicant?.email?.trim()) {
    blockers.push({
      code: "APPLICANT_EMAIL_MISSING",
      message: "Applicant email is required for student handover.",
    });
  }
  if (!applicant?.mobile?.trim()) {
    blockers.push({
      code: "APPLICANT_MOBILE_MISSING",
      message: "Applicant mobile is required for student handover.",
    });
  }

  let identity: AdmissionIdentityResolution | null = null;
  if (applicant && confirmationConfirmed) {
    identity = await resolveApplicantIdentity(applicant.id);
    identityNotes.push(...identity.notes);
    if (identity.status === "AMBIGUOUS") {
      blockers.push({
        code: "IDENTITY_AMBIGUOUS",
        message: "Multiple users match this applicant; resolve identity before handover.",
      });
    } else if (identity.status === "CONFLICT") {
      blockers.push({
        code: "IDENTITY_CONFLICT",
        message: "Applicant identity conflicts with an existing user.",
      });
    } else if (identity.status === "CROSS_INSTITUTION") {
      blockers.push({
        code: "IDENTITY_CROSS_INSTITUTION",
        message: "Matched user belongs to another institution.",
      });
    }
  }

  const mapping = confirmationConfirmed
    ? await getOfferingAcademicMapping(
        confirmation.admission_program_offering_id as string,
        (confirmation.awarding_university_id as string | null) ?? null,
      )
    : null;
  if (confirmationConfirmed && !mapping) {
    blockers.push({
      code: "ACADEMIC_BATCH_MAPPING_MISSING",
      message:
        "Academic mapping is not configured for the confirmed awarding university.",
    });
  }

  const { handover } = await getStudentHandover(confirmationId);
  if (handover?.status === "NEEDS_REVIEW") {
    blockers.push({
      code: "HANDOVER_NEEDS_REVIEW",
      message: "Handover needs review before it can continue.",
    });
  }

  let existingStudentLikely = false;
  if (identity?.userId) {
    const { data: student } = await supabase
      .from("student_profiles")
      .select("id")
      .eq("user_id", identity.userId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    existingStudentLikely = !!student;
  }

  const registerNumberPreview = confirmation.admission_number
    ? admissionNumberToRegisterNumber(confirmation.admission_number as string)
    : null;

  const alreadyCompleted = handover?.status === "COMPLETED";
  // Completed handovers already created user/profile/enrolment. Pre-handover identity
  // readiness must not contradict that final state when handover artifacts are intact.
  if (alreadyCompleted && handover) {
    const integrityOk = !!(
      handover.user_id &&
      handover.student_profile_id &&
      handover.academic_enrollment_id
    );
    if (integrityOk) {
      const linkedUserId = handover.user_id as string;
      const identityBlockerCodes = new Set([
        "IDENTITY_AMBIGUOUS",
        "IDENTITY_CONFLICT",
        "IDENTITY_CROSS_INSTITUTION",
      ]);
      for (let i = blockers.length - 1; i >= 0; i -= 1) {
        if (identityBlockerCodes.has(blockers[i]!.code)) blockers.splice(i, 1);
      }
      const completedIdentity: AdmissionIdentityResolution = {
        status: "LINKED",
        userId: linkedUserId,
        matchedBy: "USER_LINK",
        candidateUserIds: [linkedUserId],
        notes: ["Student handover completed; canonical user is linked."],
      };
      identity = completedIdentity;
      identityNotes.length = 0;
      identityNotes.push(...completedIdentity.notes);
      existingStudentLikely = true;
    } else {
      blockers.push({
        code: "HANDOVER_INTEGRITY",
        message:
          "Handover is marked completed but user, student profile, or academic enrolment is missing.",
      });
    }
  }

  const identityBlocked =
    !alreadyCompleted &&
    (identity?.status === "AMBIGUOUS" ||
      identity?.status === "CONFLICT" ||
      identity?.status === "CROSS_INSTITUTION");

  const ready =
    confirmationConfirmed &&
    blockers.length === 0 &&
    !alreadyCompleted &&
    !!identity &&
    (identity.status === "LINKED" ||
      identity.status === "UNIQUE_MATCH" ||
      identity.status === "NEW_USER_REQUIRED") &&
    !!mapping;

  const reconciliation = buildReconciliation(handover, {
    canManage: ctx.canManageConfirmations,
    blocked: identityBlocked || handover?.status === "NEEDS_REVIEW",
  });

  const canRetry =
    !!reconciliation?.canRetry &&
    confirmationConfirmed &&
    !!mapping &&
    !identityBlocked;

  let summary: string;
  if (alreadyCompleted) {
    summary =
      blockers.some((b) => b.code === "HANDOVER_INTEGRITY")
        ? blockers.map((b) => b.message).join(" ")
        : "Student handover is already completed.";
  } else if (handover?.status === "NEEDS_RETRY" || handover?.status === "FAILED") {
    summary =
      handover.failure_reason ??
      "Student handover needs retry. Existing User will be reused — do not delete the account.";
  } else if (!confirmationConfirmed) {
    summary = "Admission must be CONFIRMED before student handover.";
  } else if (blockers.length > 0) {
    summary = blockers.map((b) => b.message).join(" ");
  } else if (identity?.status === "NEW_USER_REQUIRED") {
    summary = "Ready: will provision a new STUDENT user, then finalize handover.";
  } else if (existingStudentLikely) {
    summary = "Ready: will reuse the existing student profile and finalize handover.";
  } else {
    summary = "Ready for student handover.";
  }

  return {
    confirmationConfirmed,
    confirmationId: confirmation.id as string,
    admissionNumber: (confirmation.admission_number as string) ?? null,
    applicantId: applicant?.id ?? (confirmation.applicant_id as string),
    applicantEmail: applicant?.email ?? null,
    applicantMobile: applicant?.mobile ?? null,
    linkedUserId:
      applicant?.user_id ??
      handover?.user_id ??
      handover?.resolved_user_id ??
      identity?.userId ??
      null,
    programmeOfferingId: confirmation.admission_program_offering_id as string,
    programmeId: offering?.programme_id ?? null,
    institutionId: confirmation.institution_id as string,
    existingStudentLikely,
    ready,
    summary,
    identityNotes,
    blockers,
    identity,
    mappingPresent: !!mapping,
    mappingId: mapping?.id ?? null,
    handover,
    handoverStatus: (handover?.status as AdmissionStudentHandoverStatus | undefined) ?? null,
    registerNumberPreview,
    canExecute: (ready || canRetry) && ctx.canManageConfirmations,
    reconciliation,
  };
}

export async function getStudentHandoverReadinessForApplication(
  applicationId: string,
): Promise<AdmissionStudentHandoverReadiness> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: confirmation, error } = await supabase
    .from("admission_confirmations")
    .select("id, status")
    .eq("institution_id", institutionId)
    .eq("application_id", applicationId)
    .eq("status", "CONFIRMED")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");

  if (!confirmation) {
    const { data: application } = await supabase
      .from("admission_applications")
      .select(
        `
        id,
        institution_id,
        applicant_id,
        admission_program_offering_id,
        admission_applicants!admission_applications_applicant_id_fkey!inner (email, mobile, user_id)
      `,
      )
      .eq("id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
    const applicantRaw = application.admission_applicants as
      | { email: string; mobile: string; user_id: string | null }
      | { email: string; mobile: string; user_id: string | null }[]
      | null;
    const applicant = Array.isArray(applicantRaw) ? (applicantRaw[0] ?? null) : applicantRaw;
    return emptyReadiness({
      applicantId: application.applicant_id as string,
      applicantEmail: applicant?.email ?? null,
      applicantMobile: applicant?.mobile ?? null,
      linkedUserId: applicant?.user_id ?? null,
      programmeOfferingId: application.admission_program_offering_id as string,
      institutionId: application.institution_id as string,
      identityNotes: [
        "Admission must be CONFIRMED before student handover.",
        "Name-only matching is never used.",
      ],
    });
  }

  return getStudentHandoverReadiness(confirmation.id as string);
}

export async function getApplicationHandoverPanel(
  applicationId: string,
): Promise<AdmissionApplicationHandoverPanel> {
  const readiness = await getStudentHandoverReadinessForApplication(applicationId);
  const events =
    readiness.confirmationId != null
      ? (await getStudentHandover(readiness.confirmationId)).events
      : [];
  return {
    readiness,
    handover: readiness.handover,
    events,
    canExecute: readiness.canExecute,
  };
}

export async function getHandoverReconciliation(
  confirmationId: string,
): Promise<AdmissionHandoverReconciliation> {
  const readiness = await getStudentHandoverReadiness(confirmationId);
  return (
    readiness.reconciliation ??
    buildReconciliation(readiness.handover, {
      canManage: readiness.canExecute,
      blocked: readiness.blockers.some((b) =>
        ["IDENTITY_AMBIGUOUS", "IDENTITY_CONFLICT", "IDENTITY_CROSS_INSTITUTION"].includes(
          b.code,
        ),
      ),
    })!
  );
}

export async function handoverConfirmedAdmission(
  confirmationIdOrInput: unknown,
  clientInstitutionId?: string,
): Promise<AdmissionStudentHandover> {
  requireConfigured();
  const ctx = await requireAdmissionsConfirmationManager();
  if (clientInstitutionId) {
    resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  }

  const confirmationId =
    typeof confirmationIdOrInput === "string"
      ? parseOrThrow(handoverConfirmSchema, { confirmationId: confirmationIdOrInput })
          .confirmationId
      : parseOrThrow(handoverConfirmSchema, {
          confirmationId:
            confirmationIdOrInput &&
            typeof confirmationIdOrInput === "object" &&
            "confirmationId" in confirmationIdOrInput
              ? (confirmationIdOrInput as { confirmationId: unknown }).confirmationId
              : undefined,
        }).confirmationId;

  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  const supabase = await createAuthenticatedServerClient();

  const { data: confirmation, error: confError } = await supabase
    .from("admission_confirmations")
    .select(
      `
      id,
      status,
      admission_number,
      application_id,
      applicant_id,
      admission_program_offering_id,
      admission_applicants!admission_confirmations_applicant_id_fkey!inner (
        id, email, mobile, user_id, first_name, middle_name, last_name
      )
    `,
    )
    .eq("id", confirmationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (confError) throw new AppError("INTERNAL_ERROR");
  if (!confirmation) throw new AppError("NOT_FOUND", "Confirmation was not found.");
  if (confirmation.status !== "CONFIRMED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only CONFIRMED admissions can be handed over.",
    );
  }

  const { handover: existingHandover } = await getStudentHandover(confirmationId);
  if (existingHandover?.status === "COMPLETED") {
    return existingHandover;
  }
  if (existingHandover?.status === "NEEDS_REVIEW") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Handover needs review before it can continue.",
    );
  }

  const applicantRaw = confirmation.admission_applicants as
    | {
        id: string;
        email: string;
        mobile: string;
        user_id: string | null;
        first_name: string;
        middle_name: string | null;
        last_name: string;
      }
    | {
        id: string;
        email: string;
        mobile: string;
        user_id: string | null;
        first_name: string;
        middle_name: string | null;
        last_name: string;
      }[]
    | null;
  const applicant = Array.isArray(applicantRaw) ? applicantRaw[0] : applicantRaw;
  if (!applicant) {
    throw new AppError("VALIDATION_ERROR", "Applicant was not found for confirmation.");
  }

  const identity = await resolveApplicantIdentity(applicant.id);
  if (
    identity.status === "AMBIGUOUS" ||
    identity.status === "CONFLICT" ||
    identity.status === "CROSS_INSTITUTION"
  ) {
    if (existingHandover?.id) {
      await markHandoverNeedsRetry(supabase, {
        institutionId,
        handoverId: existingHandover.id,
        failureCode: `IDENTITY_${identity.status}`,
        failureReason:
          identity.notes[0] ?? `Identity resolution blocked: ${identity.status}.`,
        actorUserId,
        status: "NEEDS_REVIEW",
      });
    }
    throw new AppError(
      "VALIDATION_ERROR",
      identity.notes[0] ?? `Identity resolution blocked: ${identity.status}.`,
    );
  }

  const registerNumber = admissionNumberToRegisterNumber(
    confirmation.admission_number as string,
  );
  const isRetry =
    !!existingHandover &&
    (existingHandover.status === "FAILED" ||
      existingHandover.status === "NEEDS_RETRY" ||
      existingHandover.status === "PENDING");
  const nextAttempt = (existingHandover?.attempt_count ?? 0) + 1;
  const nowIso = new Date().toISOString();

  // Create / lock PENDING handover BEFORE Auth invite so retries are durable.
  let handoverRow: AdmissionStudentHandover;
  if (!existingHandover) {
    const { data: pending, error: insertError } = await supabase
      .from("admission_student_handovers")
      .insert({
        institution_id: institutionId,
        admission_confirmation_id: confirmationId,
        application_id: confirmation.application_id,
        applicant_id: confirmation.applicant_id,
        admission_program_offering_id: confirmation.admission_program_offering_id,
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: nowIso,
        started_at: nowIso,
        created_by: actorUserId,
        updated_by: actorUserId,
      })
      .select("*")
      .single();
    if (insertError) mapWriteError(insertError);
    handoverRow = pending as AdmissionStudentHandover;
    await writeHandoverEvent(supabase, {
      institutionId,
      handoverId: handoverRow.id,
      eventType: "HANDOVER_PENDING_CREATED",
      remarks: `register=${registerNumber}`,
      performedBy: actorUserId,
    });
  } else {
    const { data: updated, error: updateError } = await supabase
      .from("admission_student_handovers")
      .update({
        status: "PENDING",
        failure_code: null,
        failure_reason: null,
        failed_at: null,
        attempt_count: nextAttempt,
        last_attempt_at: nowIso,
        started_at: existingHandover.started_at ?? nowIso,
        updated_by: actorUserId,
      })
      .eq("id", existingHandover.id)
      .eq("institution_id", institutionId)
      .select("*")
      .single();
    if (updateError) mapWriteError(updateError);
    handoverRow = updated as AdmissionStudentHandover;
    if (isRetry) {
      await writeHandoverEvent(supabase, {
        institutionId,
        handoverId: handoverRow.id,
        eventType: "AUTH_PROVISIONING_RETRY",
        remarks: `attempt=${nextAttempt}`,
        performedBy: actorUserId,
      });
      await writeHandoverEvent(supabase, {
        institutionId,
        handoverId: handoverRow.id,
        eventType: "HANDOVER_RESUMED",
        remarks: `attempt=${nextAttempt}`,
        performedBy: actorUserId,
      });
    }
  }

  // Prefer previously resolved ids, then linked applicant, then identity match.
  let userId: string | null =
    handoverRow.user_id ??
    handoverRow.resolved_user_id ??
    applicant.user_id ??
    identity.userId ??
    null;
  let authProvisioned = false;

  try {
    const needsAuthSync =
      !!handoverRow.resolved_user_id && !handoverRow.user_id;
    const needsNewProvision =
      !userId && identity.status === "NEW_USER_REQUIRED";

    if (needsNewProvision || needsAuthSync) {
      const fullName = admissionApplicantDisplayName(applicant);
      const provisioned = await provisionAuthUser({
        email: applicant.email,
        fullName,
        institutionId,
        role: "STUDENT",
        actorUserId,
        existingUserId: handoverRow.resolved_user_id ?? handoverRow.user_id,
      });
      userId = provisioned.id;
      authProvisioned = provisioned.provisioned;
    } else if (
      !userId &&
      (identity.status === "LINKED" || identity.status === "UNIQUE_MATCH")
    ) {
      userId = identity.userId;
    }

    if (!userId) {
      throw new AppError("VALIDATION_ERROR", "Could not resolve a user for handover.");
    }

    // Persist resolved id immediately (and user_id once public.users exists).
    await supabase
      .from("admission_student_handovers")
      .update({
        resolved_user_id: userId,
        user_id: userId,
        updated_by: actorUserId,
      })
      .eq("id", handoverRow.id)
      .eq("institution_id", institutionId);

    await writeHandoverEvent(supabase, {
      institutionId,
      handoverId: handoverRow.id,
      eventType: authProvisioned
        ? "AUTH_USER_PROVISIONED"
        : "AUTH_USER_REUSED",
      remarks: `user_id=${userId}`,
      performedBy: actorUserId,
    });

    const { data: row, error: rpcError } = await supabase.rpc(
      "finalize_admission_student_handover",
      {
        p_confirmation_id: confirmationId,
        p_user_id: userId,
        p_register_number: registerNumber,
      },
    );
    if (rpcError) mapWriteError(rpcError);
    return (Array.isArray(row) ? row[0] : row) as AdmissionStudentHandover;
  } catch (error) {
    const fieldResolved =
      error instanceof AppError ? error.fieldErrors?.resolvedUserId : undefined;
    const resolvedUserId = fieldResolved ?? userId ?? handoverRow.resolved_user_id;
    const failureCode =
      error instanceof AppError
        ? error.fieldErrors?.failureCode ||
          (error.safeMessage.includes("AUTH_USER_SYNC_PENDING")
            ? "AUTH_USER_SYNC_PENDING"
            : error.code === "VALIDATION_ERROR"
              ? String(error.safeMessage).split(":")[0]?.trim() || "HANDOVER_FAILED"
              : "HANDOVER_FAILED")
        : "HANDOVER_FAILED";
    const failureReason =
      error instanceof AppError
        ? error.safeMessage
        : "Student handover could not be completed.";

    // If invite created Auth but public.users sync failed, keep resolved_user_id for retry.
    let linkedUserId: string | null = null;
    if (resolvedUserId) {
      const { data: appUser } = await supabase
        .from("users")
        .select("id")
        .eq("id", resolvedUserId)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (appUser?.id) linkedUserId = String(appUser.id);
    }

    await markHandoverNeedsRetry(supabase, {
      institutionId,
      handoverId: handoverRow.id,
      failureCode,
      failureReason,
      actorUserId,
      resolvedUserId,
      userId: linkedUserId,
      status: "NEEDS_RETRY",
    });

    if (error instanceof AppError) throw error;
    throw new AppError("INTERNAL_ERROR", "Student handover could not be completed.");
  }
}

/** Explicit alias for managers retrying incomplete handovers. */
export async function retryStudentHandover(
  confirmationIdOrInput: unknown,
  clientInstitutionId?: string,
) {
  return handoverConfirmedAdmission(confirmationIdOrInput, clientInstitutionId);
}

export type HandoverReviewOutcome =
  | { outcome: "RELEASED"; handover: AdmissionStudentHandover }
  | { outcome: "STILL_BLOCKED"; identityStatus: string; message: string };

/**
 * Controlled exit from NEEDS_REVIEW. The manager fixes the underlying
 * identity data outside this flow, then records a reason here. Identity is
 * re-resolved with the same rules as the handover itself; no user is linked
 * by hand. Only a clean result releases the handover to NEEDS_RETRY, and
 * every review is appended to handover history.
 */
export async function resolveHandoverReview(input: {
  confirmationId: string;
  reason: string;
}): Promise<HandoverReviewOutcome> {
  requireConfigured();
  const ctx = await requireAdmissionsConfirmationManager();
  const confirmationId = parseOrThrow(handoverConfirmSchema, {
    confirmationId: input.confirmationId,
  }).confirmationId;
  const reason = String(input.reason ?? "").trim();
  if (reason.length < 5 || reason.length > 500) {
    throw new AppError("VALIDATION_ERROR", "Describe how the identity issue was resolved (5–500 characters).", {
      fieldErrors: { reason: "Enter a review note between 5 and 500 characters." },
    });
  }
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  const supabase = await createAuthenticatedServerClient();

  const { handover } = await getStudentHandover(confirmationId);
  if (!handover) throw new AppError("NOT_FOUND", "Handover was not found.");
  if (handover.status !== "NEEDS_REVIEW") {
    throw new AppError("CONFLICT", "Only handovers in NEEDS_REVIEW can be reviewed.");
  }

  const identity = await resolveApplicantIdentity(handover.applicant_id);
  const blocked =
    identity.status === "AMBIGUOUS" ||
    identity.status === "CONFLICT" ||
    identity.status === "CROSS_INSTITUTION";

  if (blocked) {
    const message = identity.notes[0] ?? `Identity resolution is still blocked: ${identity.status}.`;
    await writeHandoverEvent(supabase, {
      institutionId,
      handoverId: handover.id,
      eventType: "HANDOVER_REVIEW_STILL_BLOCKED",
      reason: `IDENTITY_${identity.status}`,
      remarks: `${reason} — ${message}`.slice(0, 1000),
      performedBy: actorUserId,
    });
    return { outcome: "STILL_BLOCKED", identityStatus: identity.status, message };
  }

  const { data: released, error } = await supabase
    .from("admission_student_handovers")
    .update({ status: "NEEDS_RETRY", updated_by: actorUserId })
    .eq("id", handover.id)
    .eq("institution_id", institutionId)
    .eq("status", "NEEDS_REVIEW")
    .select("*")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!released) throw new AppError("CONFLICT", "Handover changed during review. Refresh and try again.");

  await writeHandoverEvent(supabase, {
    institutionId,
    handoverId: handover.id,
    eventType: "HANDOVER_REVIEW_RESOLVED",
    reason: `IDENTITY_${identity.status}`,
    remarks: reason,
    performedBy: actorUserId,
  });
  await writeAuditLog({
    institutionId,
    actorUserId,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "STUDENT_HANDOVER_REVIEW_RESOLVED",
    entityType: "ADMISSION_STUDENT_HANDOVER",
    entityId: handover.id,
    before: { status: "NEEDS_REVIEW", failure_code: handover.failure_code },
    after: { status: "NEEDS_RETRY", identity_status: identity.status },
    reason,
  });
  return { outcome: "RELEASED", handover: released as AdmissionStudentHandover };
}
