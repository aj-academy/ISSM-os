import { isOsModule, type OsModule } from "@/lib/modules/catalog";

const PHONE_RE = /^[+]?[\d\s()-]{8,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const INVITE_BOTH_CAMPUSES_VALUE = "BOTH" as const;

export function moduleSupportsDualCampusInvite(rawModule: string | null | undefined): boolean {
  const parsed = parseInviteModule(String(rawModule ?? ""));
  return parsed === "ACADEMICS" || parsed === "PLACEMENTS";
}

export type InviteCampusResolution =
  | { ok: true; campusId: string; promptRequired: false }
  | { ok: true; campusId: string; promptRequired: true }
  | { ok: false; campusId: null; promptRequired: true; reason: "missing" | "none_available" };

/**
 * Resolve campus(es) for Module Admin invite.
 * - Zero campuses: cannot invite.
 * - One campus: use it automatically (no prompt).
 * - Multiple: require an explicit selection from the active campus master, or
 *   "BOTH" (UI label: All Campuses) when inviting an Academics or Placements
 *   Module Admin with >= 2 active institution campuses. Assigns every active campus.
 */
export function resolveInviteCampus(input: {
  campuses: ReadonlyArray<{ id: string }>;
  selectedCampusId: string;
  module?: string;
}): InviteCampusResolution {
  const active = [...new Set(input.campuses.map((campus) => campus.id).filter(Boolean))];
  if (active.length === 0) {
    return { ok: false, campusId: null, promptRequired: true, reason: "none_available" };
  }
  if (active.length === 1) {
    return { ok: true, campusId: active[0]!, promptRequired: false };
  }
  const selected = input.selectedCampusId.trim();
  if (
    selected === INVITE_BOTH_CAMPUSES_VALUE &&
    moduleSupportsDualCampusInvite(input.module) &&
    active.length >= 2
  ) {
    return { ok: true, campusId: INVITE_BOTH_CAMPUSES_VALUE, promptRequired: true };
  }
  if (!selected || !active.includes(selected)) {
    return { ok: false, campusId: null, promptRequired: true, reason: "missing" };
  }
  return { ok: true, campusId: selected, promptRequired: true };
}

export function resolveInviteCampusIds(input: {
  campuses: ReadonlyArray<{ id: string }>;
  selectedCampusId: string;
  module?: string;
}): string[] {
  const active = [...new Set(input.campuses.map((campus) => campus.id).filter(Boolean))];
  const resolution = resolveInviteCampus(input);
  if (!resolution.ok) return [];
  if (resolution.campusId === INVITE_BOTH_CAMPUSES_VALUE) return active;
  return [resolution.campusId];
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
    module: input.module,
  }).ok;
}
