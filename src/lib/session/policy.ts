/**
 * Role-sensitive session policy catalogue.
 *
 * Security note:
 * - Access-token lifetime is owned by Supabase Auth (project dashboard).
 * - This module defines ISSM product policy for warnings and future server
 *   enforcement. Client UI must never invent a countdown that the server
 *   does not enforce.
 * - Idle logout is NOT enforced in-app until activity tracking is approved
 *   and deployed. Until then, only JWT `expires_at` (after failed refresh)
 *   and explicit sign-out / admin revoke end a session.
 */

export const SESSION_POLICY_VERSION = "2026-11-14.1";

/** Warning lead time before a known absolute / JWT deadline. */
export const SESSION_WARNING_LEAD_MS = 5 * 60 * 1000;

/**
 * Soft client refresh cadence while a tab is visible.
 * Keeps cookies warm; does not extend beyond Supabase refresh-token lifetime.
 */
export const SESSION_CLIENT_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export type SessionDeviceClass = "DEDICATED" | "SHARED" | "EXTERNAL";

export type SessionRolePolicy = {
  /** Stable key for reports and telemetry (never log PII). */
  key: string;
  label: string;
  deviceClass: SessionDeviceClass;
  /** Proposed idle timeout (ms). Display-only until server-enforced. */
  proposedIdleMs: number;
  /** Proposed absolute session lifetime from login (ms). Display-only until server-enforced. */
  proposedAbsoluteMs: number;
  /** Whether sensitive ops should require step-up reauth when that gate exists. */
  stepUpSensitiveOps: boolean;
  notes: string;
};

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

/**
 * Default proposals for institutional review.
 * Trade-off: longer idle on dedicated staff devices vs shared kiosks / external portals.
 */
export const SESSION_ROLE_POLICIES: Record<string, SessionRolePolicy> = {
  GLOBAL_SUPER_ADMIN: {
    key: "GLOBAL_SUPER_ADMIN",
    label: "Global Super Admin",
    deviceClass: "DEDICATED",
    proposedIdleMs: 30 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: true,
    notes: "Short idle; step-up for data-protection / DR mutations.",
  },
  MODULE_ADMIN: {
    key: "MODULE_ADMIN",
    label: "Institution / Module Admin",
    deviceClass: "DEDICATED",
    proposedIdleMs: 45 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: true,
    notes: "Campus-scoped admin work; absolute shift cap ~8h.",
  },
  ADMISSIONS_ADMIN: {
    key: "ADMISSIONS_ADMIN",
    label: "Admissions Admin",
    deviceClass: "DEDICATED",
    proposedIdleMs: 45 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: true,
    notes: "Team and settings changes are sensitive.",
  },
  ADMISSIONS_MANAGER: {
    key: "ADMISSIONS_MANAGER",
    label: "Admissions Manager",
    deviceClass: "DEDICATED",
    proposedIdleMs: 60 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: false,
    notes: "Continuous CRM desk work 60–90 minutes without interruption.",
  },
  COUNSELLOR: {
    key: "COUNSELLOR",
    label: "Counsellor",
    deviceClass: "DEDICATED",
    proposedIdleMs: 60 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: false,
    notes: "Long call notes; prioritize draft recovery over short idle.",
  },
  FACULTY_COORDINATOR: {
    key: "FACULTY_COORDINATOR",
    label: "Faculty Coordinator",
    deviceClass: "DEDICATED",
    proposedIdleMs: 60 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: false,
    notes: "Timetable / marks drafting needs long continuous windows.",
  },
  FACULTY: {
    key: "FACULTY",
    label: "Faculty",
    deviceClass: "SHARED",
    proposedIdleMs: 45 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: false,
    notes: "Shared lab machines: shorter idle than dedicated desks.",
  },
  PLACEMENT_COORDINATOR: {
    key: "PLACEMENT_COORDINATOR",
    label: "Placement Coordinator",
    deviceClass: "DEDICATED",
    proposedIdleMs: 60 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: false,
    notes: "Drive drafting and offer workflows.",
  },
  STUDENT: {
    key: "STUDENT",
    label: "Student",
    deviceClass: "SHARED",
    proposedIdleMs: 30 * MIN,
    proposedAbsoluteMs: 4 * HOUR,
    stepUpSensitiveOps: false,
    notes: "Shared devices; shorter absolute window.",
  },
  VENDOR: {
    key: "VENDOR",
    label: "Vendor / External",
    deviceClass: "EXTERNAL",
    proposedIdleMs: 20 * MIN,
    proposedAbsoluteMs: 2 * HOUR,
    stepUpSensitiveOps: false,
    notes: "External portal; least privilege continuity.",
  },
  DEFAULT_STAFF: {
    key: "DEFAULT_STAFF",
    label: "Default staff",
    deviceClass: "DEDICATED",
    proposedIdleMs: 60 * MIN,
    proposedAbsoluteMs: 8 * HOUR,
    stepUpSensitiveOps: false,
    notes: "Fallback for admissions reserved roles and reviewers.",
  },
};

export function resolveSessionRolePolicy(input: {
  platformRoles?: string[];
  admissionsRole?: string | null;
  isVendor?: boolean;
}): SessionRolePolicy {
  if (input.isVendor) return SESSION_ROLE_POLICIES.VENDOR;

  const platform = input.platformRoles ?? [];
  if (platform.includes("GLOBAL_SUPER_ADMIN") || platform.includes("SUPER_ADMIN")) {
    return SESSION_ROLE_POLICIES.GLOBAL_SUPER_ADMIN;
  }
  if (platform.includes("MODULE_ADMIN")) return SESSION_ROLE_POLICIES.MODULE_ADMIN;
  if (platform.includes("FACULTY_COORDINATOR")) return SESSION_ROLE_POLICIES.FACULTY_COORDINATOR;
  if (platform.includes("FACULTY")) return SESSION_ROLE_POLICIES.FACULTY;
  if (platform.includes("PLACEMENT_COORDINATOR")) {
    return SESSION_ROLE_POLICIES.PLACEMENT_COORDINATOR;
  }
  if (platform.includes("STUDENT")) return SESSION_ROLE_POLICIES.STUDENT;

  const admissions = (input.admissionsRole ?? "").toUpperCase();
  if (admissions === "ADMISSIONS_ADMIN") return SESSION_ROLE_POLICIES.ADMISSIONS_ADMIN;
  if (admissions === "ADMISSIONS_MANAGER") return SESSION_ROLE_POLICIES.ADMISSIONS_MANAGER;
  if (admissions === "COUNSELLOR") return SESSION_ROLE_POLICIES.COUNSELLOR;
  if (admissions) return SESSION_ROLE_POLICIES.DEFAULT_STAFF;

  return SESSION_ROLE_POLICIES.DEFAULT_STAFF;
}

/** True when idle policy is enforced server-side (activity table / latch). */
export function isIdlePolicyEnforced() {
  return false;
}
