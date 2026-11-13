import { isOsModule, type OsModule } from "@/lib/modules/catalog";

const PHONE_RE = /^[+]?[\d\s()-]{8,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type InviteCampusResolution =
  | { ok: true; campusId: string; promptRequired: false }
  | { ok: true; campusId: string; promptRequired: true }
  | { ok: false; campusId: null; promptRequired: true; reason: "missing" | "none_available" };

/**
 * Resolve campus for Module Admin invite.
 * - Zero campuses: cannot invite.
 * - One campus: use it automatically (no prompt).
 * - Multiple: require an explicit selection from the active campus master.
 */
export function resolveInviteCampus(input: {
  campuses: ReadonlyArray<{ id: string }>;
  selectedCampusId: string;
}): InviteCampusResolution {
  const active = input.campuses.map((campus) => campus.id).filter(Boolean);
  if (active.length === 0) {
    return { ok: false, campusId: null, promptRequired: true, reason: "none_available" };
  }
  if (active.length === 1) {
    return { ok: true, campusId: active[0]!, promptRequired: false };
  }
  const selected = input.selectedCampusId.trim();
  if (!selected || !active.includes(selected)) {
    return { ok: false, campusId: null, promptRequired: true, reason: "missing" };
  }
  return { ok: true, campusId: selected, promptRequired: true };
}

export function isValidInvitePhone(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;
  if (!PHONE_RE.test(value)) return false;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15;
}

export function isValidInviteEmail(raw: string): boolean {
  return EMAIL_RE.test(raw.trim().toLowerCase());
}

export function parseInviteModule(raw: string): OsModule | null {
  return isOsModule(raw.trim().toUpperCase()) ? (raw.trim().toUpperCase() as OsModule) : null;
}

export function canSubmitModuleAdminInvite(input: {
  fullName: string;
  email: string;
  phone: string;
  module: string;
  campuses: ReadonlyArray<{ id: string }>;
  selectedCampusId: string;
  pending: boolean;
}): boolean {
  if (input.pending) return false;
  if (!input.fullName.trim()) return false;
  if (!isValidInviteEmail(input.email)) return false;
  if (!isValidInvitePhone(input.phone)) return false;
  if (!parseInviteModule(input.module)) return false;
  return resolveInviteCampus({
    campuses: input.campuses,
    selectedCampusId: input.selectedCampusId,
  }).ok;
}
