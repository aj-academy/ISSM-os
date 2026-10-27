/**
 * Assessment Center monitoring evidence — pure policy and view models.
 * Snapshot images are private, short-lived, and expire after 10 days.
 */

export const ADMISSION_MET_MONITORING_BUCKET = "admission-met-monitoring" as const;
export const ADMISSION_MET_MONITORING_RETENTION_DAYS = 10;
export const ADMISSION_MET_MONITORING_SIGNED_URL_TTL_SECONDS = 90;
export const ADMISSION_MET_MONITORING_MAX_BYTES = 1_048_576;
export const ADMISSION_MET_SNAPSHOT_INTERVAL_OPTIONS = [1, 2, 3, 5] as const;
export type AdmissionMetSnapshotIntervalMinutes =
  (typeof ADMISSION_MET_SNAPSHOT_INTERVAL_OPTIONS)[number];
export const ADMISSION_MET_SNAPSHOT_INTERVAL_DEFAULT: AdmissionMetSnapshotIntervalMinutes = 3;

export function normalizeSnapshotIntervalMinutes(
  value: unknown,
): AdmissionMetSnapshotIntervalMinutes {
  const minutes = Number(value);
  if (
    ADMISSION_MET_SNAPSHOT_INTERVAL_OPTIONS.includes(
      minutes as AdmissionMetSnapshotIntervalMinutes,
    )
  ) {
    return minutes as AdmissionMetSnapshotIntervalMinutes;
  }
  return ADMISSION_MET_SNAPSHOT_INTERVAL_DEFAULT;
}

export const ADMISSION_MONITORING_GRANT_CAPABILITIES = [
  "monitoring_review",
  "view_snapshots",
] as const;
export type AdmissionMonitoringGrantCapability =
  (typeof ADMISSION_MONITORING_GRANT_CAPABILITIES)[number];

export const ADMISSION_MONITORING_ACCESS_ACTIONS = [
  "VIEW_SUMMARY",
  "VIEW_TIMELINE",
  "VIEW_SNAPSHOT",
  "DOWNLOAD_SNAPSHOT",
] as const;
export type AdmissionMonitoringAccessAction =
  (typeof ADMISSION_MONITORING_ACCESS_ACTIONS)[number];

export type AssessmentMonitoringConsentStatus =
  | "GRANTED"
  | "DENIED"
  | "UNKNOWN"
  | "NOT_REQUIRED";

export type AssessmentMonitoringEventView = {
  id: string;
  eventType: string;
  occurredAt: string;
  label: string;
};

export type AssessmentMonitoringSnapshotView = {
  id: string;
  capturedAt: string;
  expiresAt: string;
  consentCaptured: boolean;
  expired: boolean;
  contentType: string;
  /** Present only after an authorized short-lived URL is minted. Never a Storage path. */
  imageUrl: string | null;
  imageUrlExpiresInSeconds: number | null;
};

export type AssessmentMonitoringCapabilities = {
  canViewSummary: boolean;
  canReviewEvidence: boolean;
  canViewSnapshots: boolean;
};

export type AssessmentMonitoringDossier = {
  attemptId: string;
  applicationId: string | null;
  applicantId: string | null;
  testTitle: string;
  testCode: string | null;
  attemptStatus: string;
  officialResultVisible: boolean;
  officialResult: string | null;
  officialScore: number | null;
  officialMaxScore: number | null;
  evaluationStatus: string | null;
  cameraRequired: boolean;
  consentStatus: AssessmentMonitoringConsentStatus;
  consentAt: string | null;
  eventCount: number;
  warningCount: number;
  events: AssessmentMonitoringEventView[];
  evidenceState: "AVAILABLE" | "EXPIRED" | "NONE" | "HIDDEN";
  evidenceExpiresAt: string | null;
  snapshots: AssessmentMonitoringSnapshotView[];
  capabilities: AssessmentMonitoringCapabilities;
};

export type AssessmentMonitoringSummaryCard = {
  attemptId: string;
  applicationId: string | null;
  applicationNumber: string | null;
  testTitle: string;
  attemptStatus: string;
  officialResultVisible: boolean;
  officialResult: string | null;
  eventCount: number;
  warningCount: number;
  consentStatus: AssessmentMonitoringConsentStatus;
  evidenceState: "AVAILABLE" | "EXPIRED" | "NONE" | "HIDDEN";
};

const WARNING_EVENT_TYPES = new Set([
  "CAMERA_DENIED",
  "CAMERA_DISCONNECTED",
  "TAB_HIDDEN",
  "WINDOW_BLUR",
  "FULLSCREEN_EXIT",
  "CONNECTION_LOST",
]);

const EVENT_LABELS: Record<string, string> = {
  CAMERA_GRANTED: "Camera access granted",
  CAMERA_DENIED: "Camera access denied",
  CAMERA_DISCONNECTED: "Camera disconnected",
  TAB_HIDDEN: "Tab hidden",
  WINDOW_BLUR: "Window lost focus",
  FULLSCREEN_EXIT: "Fullscreen exited",
  CONNECTION_LOST: "Connection lost",
  ATTEMPT_RESUMED: "Attempt resumed",
  SNAPSHOT_CAPTURED: "Monitoring still captured",
  SNAPSHOT_UPLOAD_FAILED: "Monitoring still upload failed",
};

export function monitoringEventLabel(eventType: string) {
  return EVENT_LABELS[eventType] ?? eventType.replaceAll("_", " ").toLowerCase();
}

export function isMonitoringWarningEvent(eventType: string) {
  return WARNING_EVENT_TYPES.has(eventType);
}

export function deriveMonitoringConsent(input: {
  cameraRequired: boolean;
  eventTypes: string[];
}): { status: AssessmentMonitoringConsentStatus; atEventType: string | null } {
  if (!input.cameraRequired) {
    return { status: "NOT_REQUIRED", atEventType: null };
  }
  if (input.eventTypes.includes("CAMERA_GRANTED")) {
    return { status: "GRANTED", atEventType: "CAMERA_GRANTED" };
  }
  if (input.eventTypes.includes("CAMERA_DENIED")) {
    return { status: "DENIED", atEventType: "CAMERA_DENIED" };
  }
  return { status: "UNKNOWN", atEventType: null };
}

export function monitoringSnapshotRetentionExpiresAt(capturedAt: Date | string) {
  const captured = typeof capturedAt === "string" ? new Date(capturedAt) : capturedAt;
  const expires = new Date(captured.getTime());
  expires.setUTCDate(expires.getUTCDate() + ADMISSION_MET_MONITORING_RETENTION_DAYS);
  return expires;
}

export function isMonitoringSnapshotExpired(input: {
  expiresAt: string;
  purgedAt?: string | null;
  now?: Date;
}) {
  if (input.purgedAt) return true;
  const now = input.now ?? new Date();
  return new Date(input.expiresAt).getTime() <= now.getTime();
}

export function resolveMonitoringEvidenceState(input: {
  canViewSnapshots: boolean;
  snapshots: Array<{ expiresAt: string; purgedAt?: string | null }>;
  now?: Date;
}): AssessmentMonitoringDossier["evidenceState"] {
  if (!input.canViewSnapshots) return "HIDDEN";
  if (input.snapshots.length === 0) return "NONE";
  const anyLive = input.snapshots.some(
    (snapshot) => !isMonitoringSnapshotExpired({ ...snapshot, now: input.now }),
  );
  return anyLive ? "AVAILABLE" : "EXPIRED";
}

/**
 * Role defaults for monitoring access.
 * Managers and reviewers need an explicit monitoring_review grant.
 * Snapshot images need an additional view_snapshots grant except Admissions Admin / module admin.
 */
export function resolveAssessmentMonitoringCapabilities(input: {
  canManageApplications: boolean;
  admissionsRole: string | null;
  isModuleAdmin: boolean;
  hasMonitoringReviewGrant: boolean;
  hasSnapshotGrant: boolean;
}): AssessmentMonitoringCapabilities {
  const role = input.admissionsRole;
  const isAdmin =
    input.isModuleAdmin ||
    role === "ADMISSIONS_ADMIN" ||
    role === "MODULE_ADMIN" ||
    role === "SUPER_ADMIN" ||
    role === "GLOBAL_SUPER_ADMIN";
  const canReviewEvidence =
    isAdmin ||
    ((role === "ADMISSIONS_MANAGER" || role === "APPLICATION_REVIEWER") &&
      input.hasMonitoringReviewGrant);
  const canViewSnapshots =
    isAdmin || (canReviewEvidence && input.hasSnapshotGrant);
  return {
    canViewSummary: input.canManageApplications,
    canReviewEvidence,
    canViewSnapshots,
  };
}

export function buildMonitoringObjectKey(input: {
  institutionId: string;
  attemptId: string;
  snapshotId: string;
  extension: "jpg" | "png" | "webp";
}) {
  return `${input.institutionId}/${input.attemptId}/${input.snapshotId}.${input.extension}`;
}

export function redactMonitoringDossierForCounsellor(
  dossier: AssessmentMonitoringDossier,
): AssessmentMonitoringDossier {
  if (dossier.capabilities.canViewSnapshots) return dossier;
  return {
    ...dossier,
    evidenceState: "HIDDEN",
    evidenceExpiresAt: null,
    snapshots: [],
  };
}
