export const CAMPUS_QUERY_PARAM = "campus";
export const CAMPUS_COOKIE = "issm_campus_view";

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
};

/**
 * Operational view for Global Super Admin only.
 * Does not select the first campus when nothing valid is stored.
 * Normal users receive null so a campus switcher is not shown.
 */
export function resolveCampusView(input: {
  isGlobalSuperAdmin: boolean;
  campuses: CampusOption[];
  requestedCampusId?: string | null;
  cookieCampusId?: string | null;
}): CampusView | null {
  if (!input.isGlobalSuperAdmin) return null;
  const active = input.campuses
    .filter((campus) => campus.status === "ACTIVE")
    .sort(
      (left, right) =>
        left.displayOrder - right.displayOrder || left.name.localeCompare(right.name),
    );
  const requested = active.find((campus) => campus.id === input.requestedCampusId) ?? null;
  const remembered = active.find((campus) => campus.id === input.cookieCampusId) ?? null;
  const selected = requested ?? remembered;
  return {
    campuses: active,
    selected,
    selectionRequired: selected == null,
    interaction: "selector",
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
 * More than one granted campus fails closed.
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
  if (input.grantedCampusIds.length !== 1) return false;
  return input.grantedCampusIds[0] === input.rowCampusId;
}
