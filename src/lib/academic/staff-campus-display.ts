export type AssignedCampusRecord = {
  id?: string | null;
  code?: string | null;
  name?: string | null;
  displayOrder?: number | null;
};

const CANONICAL_CAMPUS_NAME_BY_CODE: Record<string, string> = {
  ALU: "Alagappa",
  MUST: "Malaysian",
};

const CANONICAL_CAMPUS_ORDER_BY_CODE: Record<string, number> = {
  ALU: 1,
  MUST: 2,
};

/**
 * Resolves the canonical human-readable name for a persisted campus row.
 * Uses the stored `campuses.name` from the database, falling back to the
 * canonical code mapping only when `name` is empty or still stores the code.
 */
export function resolveCanonicalCampusName(campus: AssignedCampusRecord): string | null {
  const code = String(campus.code ?? "")
    .trim()
    .toUpperCase();
  const rawName = String(campus.name ?? "").trim();
  if (rawName && rawName.toUpperCase() !== code) {
    return rawName;
  }
  if (code && CANONICAL_CAMPUS_NAME_BY_CODE[code]) {
    return CANONICAL_CAMPUS_NAME_BY_CODE[code];
  }
  return rawName || null;
}

/**
 * Formats persisted campus assignments for read-only display in Academics UI.
 * - ALU -> "Alagappa"
 * - MUST -> "Malaysian"
 * - Both -> "Alagappa, Malaysian"
 * - None -> "Not assigned"
 */
export function formatAssignedCampusNames(
  campuses: readonly AssignedCampusRecord[],
): string {
  const seen = new Set<string>();
  const normalized: Array<{ name: string; order: number }> = [];

  for (const campus of campuses) {
    const name = resolveCanonicalCampusName(campus);
    if (!name) continue;
    const dedupeKey = name.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const code = String(campus.code ?? "")
      .trim()
      .toUpperCase();
    const order =
      typeof campus.displayOrder === "number" && Number.isFinite(campus.displayOrder)
        ? campus.displayOrder
        : (CANONICAL_CAMPUS_ORDER_BY_CODE[code] ?? 999);
    normalized.push({ name, order });
  }

  if (normalized.length === 0) return "Not assigned";

  normalized.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return normalized.map((item) => item.name).join(", ");
}

export type AcademicsStaffActionState = {
  canEdit: boolean;
  canDelete: boolean;
  canToggleStatus: boolean;
  statusAction: "DISABLE" | "ENABLE" | null;
  statusActionLabel: "Disable" | "Enable" | null;
};

/**
 * Computes authorized per-row actions for Academics Staff Access:
 * - Edit, Delete, and a single dynamic Disable OR Enable action.
 * - Protects self-lockout, privileged admin accounts, and suspended or
 *   platform-disabled accounts from unauthorized Academics-level mutations.
 */
export function resolveAcademicsStaffActionState(input: {
  actorUserId: string;
  targetUserId: string;
  accountStatus: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  academicsAccessStatus: "ACTIVE" | "INACTIVE";
  targetIsProtectedAdmin: boolean;
}): AcademicsStaffActionState {
  const isSelf = input.actorUserId === input.targetUserId;
  const protectedTarget = isSelf || input.targetIsProtectedAdmin;

  const canEdit = !protectedTarget;
  const canDelete = !protectedTarget;

  // Never allow Academics-only toggle on self, privileged admins, suspended
  // (security-blocked) accounts, or accounts disabled at the platform level.
  if (protectedTarget || input.accountStatus !== "ACTIVE") {
    return {
      canEdit,
      canDelete,
      canToggleStatus: false,
      statusAction: null,
      statusActionLabel: null,
    };
  }

  if (input.academicsAccessStatus === "ACTIVE") {
    return {
      canEdit,
      canDelete,
      canToggleStatus: true,
      statusAction: "DISABLE",
      statusActionLabel: "Disable",
    };
  }

  return {
    canEdit,
    canDelete,
    canToggleStatus: true,
    statusAction: "ENABLE",
    statusActionLabel: "Enable",
  };
}
