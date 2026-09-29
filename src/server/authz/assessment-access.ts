import "server-only";

import { assertAcademicAssessmentActionAllowedForRole } from "@/lib/academic/assessment-lifecycle";
import {
  assertAssessmentTimeZone,
  assessmentCivilDateFromCivilDateTime,
  assessmentCivilDateFromInstant,
  isAssessmentCivilDateTime,
} from "@/lib/academic/assessment-schedule";
import { isCivilDate } from "@/lib/academic/faculty-access";
import { anyScopeMatches } from "@/lib/academic/scope";
import { AppError } from "@/lib/errors/app-error";
import {
  assertFacultySubjectAccess,
  isAcademicAdminSession,
  loadCoordinatorScopes,
} from "@/server/authz/academic-access";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { hasAnyRole } from "@/types/roles";
import type {
  AcademicAssessmentAction,
  AcademicAssessmentActorRole,
  AssessmentClassScope,
} from "@/types/academic-assessments";

export type AssessmentScopeInput = Omit<AssessmentClassScope, "institutionId">;

export type AuthorizedAssessmentActor = {
  session: SessionUser;
  role: AcademicAssessmentActorRole;
  scope: AssessmentClassScope;
  onDate: string;
};

export async function resolveAssessmentTimeZone(institutionId: string) {
  return assertAssessmentTimeZone(await getInstitutionTimezone(institutionId));
}

export async function assessmentDateForStoredStart(institutionId: string, startsAtIso: string) {
  return assessmentCivilDateFromInstant(startsAtIso, await resolveAssessmentTimeZone(institutionId));
}

/**
 * Resolves the strongest applicable role for an assessment action on one
 * subject + section. The institution always comes from the session, never the
 * caller. onDate is the institution-local civil date of the assessment start.
 */
export async function authorizeAcademicAssessmentAction(input: {
  action: AcademicAssessmentAction;
  scope: AssessmentScopeInput;
  onDate: string;
}): Promise<AuthorizedAssessmentActor> {
  if (!isCivilDate(input.onDate)) {
    throw new AppError("VALIDATION_ERROR", "Assessment date must be YYYY-MM-DD.");
  }
  const session = await requireActiveUser();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access to this assessment.");
  }
  const scope: AssessmentClassScope = { institutionId, ...input.scope };

  let role: AcademicAssessmentActorRole | null = null;
  if (isAcademicAdminSession(session)) {
    role = "ACADEMIC_ADMIN";
  } else if (hasAnyRole(session.roles, ["FACULTY_COORDINATOR"])) {
    const scopes = await loadCoordinatorScopes(session);
    if (anyScopeMatches(scopes, scope)) {
      role = "FACULTY_COORDINATOR";
    }
  }
  if (role === null && hasAnyRole(session.roles, ["FACULTY"])) {
    await assertFacultySubjectAccess({ ...scope, onDate: input.onDate });
    role = "FACULTY";
  }
  if (role === null) {
    throw new AppError("FORBIDDEN", "You do not have access to this assessment.");
  }

  assertAcademicAssessmentActionAllowedForRole(input.action, role);
  return { session, role, scope, onDate: input.onDate };
}

/** Faculty must be assigned on the proposed NEW date, not the original one. */
export async function authorizeAcademicAssessmentReschedule(input: {
  scope: AssessmentScopeInput;
  newStartsAt: string;
}) {
  if (!isAssessmentCivilDateTime(input.newStartsAt)) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid date and time.");
  }
  return authorizeAcademicAssessmentAction({
    action: "RESCHEDULE",
    scope: input.scope,
    onDate: assessmentCivilDateFromCivilDateTime(input.newStartsAt),
  });
}
