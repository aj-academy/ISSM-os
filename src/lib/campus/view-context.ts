export const CAMPUS_QUERY_PARAM = "campus";
export const CAMPUS_COOKIE = "issm_campus_view";
export const CAMPUS_ALL_VALUE = "ALL" as const;

export type CampusOption = {
  id: string;
  code: string;
  name: string;
  displayOrder: number;
  status: string;
};

export type CampusViewInteraction = "selector" | "indicator";

export type CampusView = {
  campuses: CampusOption[];
  /** Null until a valid ACTIVE campus is explicitly selected or restored. */
  selected: CampusOption | null;
  selectionRequired: boolean;
  /**
   * selector: Global Super Admin cookie switcher.
   * indicator: read-only campus name. Not a switcher and not an awarding university.
   */
  interaction: CampusViewInteraction;
  /** True only for Global Super Admin — enables the institution-wide "All" option. */
  allowAllOption?: boolean;
};

/**
 * Operational campus selector for Global Super Admin or multi-campus staff.
 * Does not select the first campus when nothing valid is stored.
 * Single-campus staff use the indicator helper instead.
 */
export function resolveCampusView(input: {
  isGlobalSuperAdmin: boolean;
  campuses: CampusOption[];
  requestedCampusId?: string | null;
  cookieCampusId?: string | null;
  /**
   * When true, non-GSA callers may also receive a selector (multi-campus staff).
   * Campuses must already be filtered to the authorized set by the caller.
   */
  allowStaffSelector?: boolean;
}): CampusView | null {
  if (!input.isGlobalSuperAdmin && !input.allowStaffSelector) return null;
  const active = input.campuses
    .filter((campus) => campus.status === "ACTIVE")
    .sort(
      (left, right) =>
        left.displayOrder - right.displayOrder || left.name.localeCompare(right.name),
    );
  const requestedIsAll =
    input.isGlobalSuperAdmin &&
    typeof input.requestedCampusId === "string" &&
    input.requestedCampusId.trim().toUpperCase() === CAMPUS_ALL_VALUE;
  const requested = requestedIsAll
    ? null
    : (active.find((campus) => campus.id === input.requestedCampusId) ?? null);
  const remembered = requestedIsAll
    ? null
    : (active.find((campus) => campus.id === input.cookieCampusId) ?? null);
  const selected = requested ?? remembered;
  return {
    campuses: active,
    selected,
    selectionRequired: selected == null,
    interaction: "selector",
    ...(input.isGlobalSuperAdmin ? { allowAllOption: true } : {}),
  };
}

/**
 * Read-only campus label for a single assigned campus.
 * Empty campus list so this view cannot drive the Global Super Admin switcher.
 * A missing campus fails closed.
 */
/**
 * Prominent non-GSA label. ALU and MUST use the operational campus names.
 * Other campuses keep their stored name. This is not an awarding university.
 */
export function prominentCampusName(
  campus: { code?: string | null; name?: string | null } | null | undefined,
): string | null {
  const code = campus?.code?.trim().toUpperCase() ?? "";
  if (code === "ALU") return "ALAGAPPA CAMPUS";
  if (code === "MUST") return "MALAYSIAN CAMPUS";
  const name = campus?.name?.trim() ?? "";
  return name || null;
}

export function resolveAssignedCampusIndicator(
  campus: CampusOption | null | undefined,
): CampusView | null {
  if (!campus?.id || !campus.name.trim()) return null;
  return {
    campuses: [],
    selected: campus,
    selectionRequired: false,
    interaction: "indicator",
  };
}

/** Campus-sensitive writes require an explicit validated campus. */
export function assertOperationalCampusId(campusId: string | null | undefined): string {
  const id = campusId?.trim() ?? "";
  if (!id) {
    throw new Error("CAMPUS_CONTEXT_REQUIRED");
  }
  return id;
}

/**
 * Staff campus visibility. A missing campus fails closed for ordinary staff.
 * Global Super Admin may see unassigned records. A person may see their own row.
 * Authorization uses the full ACTIVE membership set.
 */
export function campusAccessAllowed(input: {
  isGlobalSuperAdmin: boolean;
  isSelf: boolean;
  rowCampusId: string | null;
  grantedCampusIds: readonly string[];
}): boolean {
  if (input.isGlobalSuperAdmin) return true;
  if (input.isSelf) return true;
  if (input.rowCampusId == null) return false;
  if (input.grantedCampusIds.length === 0) return false;
  return input.grantedCampusIds.includes(input.rowCampusId);
}

/** Pick an authorized operational campus from cookie/request; never invent one. */
export function resolveAuthorizedOperationalCampusId(input: {
  authorizedCampusIds: readonly string[];
  requestedCampusId?: string | null;
  cookieCampusId?: string | null;
}): string | null {
  const authorized = new Set(input.authorizedCampusIds.filter(Boolean));
  if (authorized.size === 0) return null;
  if (input.requestedCampusId && authorized.has(input.requestedCampusId)) {
    return input.requestedCampusId;
  }
  if (input.cookieCampusId && authorized.has(input.cookieCampusId)) {
    return input.cookieCampusId;
  }
  if (authorized.size === 1) {
    return input.authorizedCampusIds.find((id) => authorized.has(id)) ?? null;
  }
  return null;
}
