import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { dispatchStudentInvitation } from "@/server/services/user-provisioning/provision";
import type { RoleCode } from "@/types/roles";

export const MAX_BULK_STUDENT_INVITES = 50;
const CONTROLLED_DISPATCH_DELAY_MS = 250;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StudentInviteOutcomeStatus =
  | "SENT"
  | "ALREADY_ACTIVATED"
  | "COOLDOWN"
  | "INELIGIBLE"
  | "FAILED";

export type StudentInviteOutcomeRow = {
  studentProfileId: string;
  registerNumber: string;
  fullName: string;
  officialEmail: string;
  status: StudentInviteOutcomeStatus;
  message: string;
};

export type BulkStudentInviteResult = {
  requested: number;
  sent: number;
  alreadyActivated: number;
  cooldown: number;
  ineligible: number;
  failed: number;
  results: StudentInviteOutcomeRow[];
};

export function validateStudentInviteSelection(rawIds: unknown): string[] {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Select at least one student to invite.");
  }
  const unique = [...new Set(rawIds.map((v) => String(v ?? "").trim()).filter(Boolean))];
  if (unique.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Select at least one student to invite.");
  }
  if (unique.length > MAX_BULK_STUDENT_INVITES) {
    throw new AppError(
      "VALIDATION_ERROR",
      `You can send invitations to at most ${MAX_BULK_STUDENT_INVITES} students at a time.`,
    );
  }
  for (const id of unique) {
    if (!UUID_REGEX.test(id)) {
      throw new AppError("VALIDATION_ERROR", "One or more selected student IDs are invalid.");
    }
  }
  return unique;
}

export async function sendStudentInvitations(rawStudentProfileIds: unknown): Promise<BulkStudentInviteResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const studentProfileIds = validateStudentInviteSelection(rawStudentProfileIds);

  let actorCampusId: string | null = null;
  try {
    actorCampusId = await resolveActorCampusIdForSession(session);
  } catch {
    actorCampusId = null;
  }

  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("student_profiles")
    .select("id, user_id, register_number, full_name, official_email, status, current_campus_id")
    .eq("institution_id", session.user.institution_id)
    .in("id", studentProfileIds);
  if (actorCampusId) {
    query = query.eq("current_campus_id", actorCampusId);
  }

  const { data: rows, error } = await query;
  if (error) {
    logger.error("Failed to load students for invitation dispatch", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Students could not be loaded for invitations.");
  }

  const byId = new Map((rows ?? []).map((r) => [String(r.id), r]));
  const results: StudentInviteOutcomeRow[] = [];
  let sent = 0;
  let alreadyActivated = 0;
  let cooldown = 0;
  let ineligible = 0;
  let failed = 0;

  // Controlled sequential dispatch — never fires 50 simultaneous SMTP calls.
  for (let i = 0; i < studentProfileIds.length; i += 1) {
    const id = studentProfileIds[i];
    const student = byId.get(id);
    if (!student) {
      ineligible += 1;
      results.push({
        studentProfileId: id,
        registerNumber: "",
        fullName: "Unauthorized or unavailable student",
        officialEmail: "",
        status: "INELIGIBLE",
        message: "Student is outside your authorized campus or data scope.",
      });
      continue;
    }

    if (student.status !== "ACTIVE") {
      ineligible += 1;
      results.push({
        studentProfileId: String(student.id),
        registerNumber: String(student.register_number),
        fullName: String(student.full_name),
        officialEmail: String(student.official_email),
        status: "INELIGIBLE",
        message: "Only active students can receive invitations.",
      });
      continue;
    }

    try {
      const dispatched = await dispatchStudentInvitation({
        authUserId: String(student.user_id),
        email: String(student.official_email),
        fullName: String(student.full_name),
        institutionId: session.user.institution_id,
        inviteRedirectModule: "ACADEMICS",
      });

      if (dispatched.delivery === "REUSED") {
        alreadyActivated += 1;
        results.push({
          studentProfileId: String(student.id),
          registerNumber: String(student.register_number),
          fullName: String(student.full_name),
          officialEmail: String(student.official_email),
          status: "ALREADY_ACTIVATED",
          message: "Student account is already active or recently invited.",
        });
      } else {
        sent += 1;
        results.push({
          studentProfileId: String(student.id),
          registerNumber: String(student.register_number),
          fullName: String(student.full_name),
          officialEmail: String(student.official_email),
          status: "SENT",
          message: "Invitation email dispatched.",
        });
      }
    } catch (err) {
      const failCode = isAppError(err) ? err.fieldErrors?.failureCode : undefined;
      if (
        failCode === "INVITE_COOLDOWN_ACTIVE" ||
        failCode === "INVITE_IN_FLIGHT" ||
        failCode === "INVITE_AMBIGUOUS_HOLD"
      ) {
        cooldown += 1;
        results.push({
          studentProfileId: String(student.id),
          registerNumber: String(student.register_number),
          fullName: String(student.full_name),
          officialEmail: String(student.official_email),
          status: "COOLDOWN",
          message: isAppError(err)
            ? err.safeMessage
            : "Invitation cooldown is active. Wait before retrying.",
        });
      } else {
        failed += 1;
        results.push({
          studentProfileId: String(student.id),
          registerNumber: String(student.register_number),
          fullName: String(student.full_name),
          officialEmail: String(student.official_email),
          status: "FAILED",
          message: isAppError(err)
            ? err.safeMessage
            : "Invitation could not be delivered.",
        });
      }
    }

    if (i < studentProfileIds.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, CONTROLLED_DISPATCH_DELAY_MS));
    }
  }

  const actorRole = (session.roles[0] ?? "MODULE_ADMIN") as RoleCode;
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole,
    action: "STUDENT_INVITATIONS_DISPATCHED",
    entityType: "STUDENT_PROFILE",
    entityId: studentProfileIds[0],
    after: {
      requested: studentProfileIds.length,
      sent,
      alreadyActivated,
      cooldown,
      ineligible,
      failed,
    },
  });

  return {
    requested: studentProfileIds.length,
    sent,
    alreadyActivated,
    cooldown,
    ineligible,
    failed,
    results,
  };
}
