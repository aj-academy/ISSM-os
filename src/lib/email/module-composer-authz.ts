/**
 * Module-native authorization for the shared manual email composer.
 * Pure helpers — server services must still call require* session guards.
 */

export type ManualComposerModule = "ADMISSIONS" | "ACADEMICS" | "PLACEMENTS";

export type ManualComposerCapability = {
  canCompose: boolean;
  canSend: boolean;
  canManageDrafts: boolean;
  canAttach: boolean;
  canViewHistory: boolean;
};

export function admissionsComposerCapabilities(input: {
  canSendStudentRecordEmail: boolean;
  canWriteCustomEmailContent: boolean;
  canViewStudentCommunicationHistory: boolean;
}): ManualComposerCapability {
  const canCompose = input.canWriteCustomEmailContent === true;
  const canSend = canCompose && input.canSendStudentRecordEmail === true;
  return {
    canCompose,
    canSend,
    canManageDrafts: canCompose,
    canAttach: canCompose,
    canViewHistory: input.canViewStudentCommunicationHistory === true,
  };
}

/** Academics staff who may email a linked student record. */
export function academicsComposerCapabilities(input: {
  isAcademicStaff: boolean;
  isModuleAdmin: boolean;
}): ManualComposerCapability {
  const allowed = input.isAcademicStaff || input.isModuleAdmin;
  return {
    canCompose: allowed,
    canSend: allowed,
    canManageDrafts: allowed,
    canAttach: allowed,
    canViewHistory: allowed,
  };
}

/** Placements officers / coordinators. */
export function placementsComposerCapabilities(input: {
  isPlacementOperator: boolean;
}): ManualComposerCapability {
  const allowed = input.isPlacementOperator === true;
  return {
    canCompose: allowed,
    canSend: allowed,
    canManageDrafts: allowed,
    canAttach: allowed,
    canViewHistory: allowed,
  };
}

export function assertComposerCanSend(caps: ManualComposerCapability) {
  return caps.canSend === true;
}

export function recordLinkageRequired(module: ManualComposerModule): "admissions" | "student_or_employer" {
  return module === "ADMISSIONS" ? "admissions" : "student_or_employer";
}
