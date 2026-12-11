/**
 * Academic Staff Directory (Option A) — pure reconciliation and view builder.
 *
 * Keeps Teaching Faculty (`faculty_profiles`) strictly separate from administrative
 * leadership (`ACADEMICS MODULE_ADMIN`) and non-teaching coordinators (`FACULTY_COORDINATOR`)
 * while surfacing a deduplicated per-campus directory for Academics Admins.
 *
 * Rules:
 * - Never synthesize artificial `faculty_profiles` rows for non-teaching staff.
 * - Never mark non-teaching staff as eligible for timetable / subject allocation.
 * - Deduplicate strictly by immutable `user_id` within a campus so dual-role staff
 *   (e.g., Coordinator + Teaching Faculty) appear once in `all` with combined role labels.
 */

export const ACADEMIC_STAFF_VIEWS = ["all", "teaching", "leadership"] as const;
export type AcademicStaffView = (typeof ACADEMIC_STAFF_VIEWS)[number];

export type AcademicStaffCategory =
  | "TEACHING_FACULTY"
  | "LEADERSHIP_COORDINATOR"
  | "DUAL_ROLE";

export type AcademicStaffDirectoryCounts = {
  allStaff: number;
  teachingFaculty: number;
  leadershipAndCoordinators: number;
};

export type AcademicStaffDirectoryRow = {
  id: string;
  user_id: string;
  faculty_profile_id: string | null;
  has_teaching_profile: boolean;
  staff_category: AcademicStaffCategory;
  employee_id: string | null;
  full_name: string;
  official_email: string;
  phone: string | null;
  department: string | null;
  designation: string | null;
  role_labels: string[];
  primary_role_label: string;
  status: string;
  campus_ids: string[];
  created_at: string | null;
  updated_at: string | null;
};

export type AcademicStaffFacultyProfileInput = {
  id: string;
  user_id: string;
  employee_id: string | null;
  full_name: string;
  official_email: string;
  phone: string | null;
  department: string | null;
  designation: string | null;
  status: string;
  created_at: string | null;
  updated_at: string | null;
};

export type AcademicStaffRoleUserInput = {
  user_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  status: string;
};

export function parseAcademicStaffView(value: unknown): AcademicStaffView {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if ((ACADEMIC_STAFF_VIEWS as readonly string[]).includes(normalized)) {
    return normalized as AcademicStaffView;
  }
  return "all";
}

function normalizeStatus(status: string | null | undefined): string {
  return String(status ?? "ACTIVE")
    .trim()
    .toUpperCase();
}

function matchesSearch(row: AcademicStaffDirectoryRow, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const fields = [
    row.full_name,
    row.official_email,
    row.employee_id ?? "",
    row.designation ?? "",
    row.department ?? "",
    row.primary_role_label,
    row.role_labels.join(" "),
  ];
  return fields.some((field) => field.toLowerCase().includes(needle));
}

export function buildAcademicStaffDirectory(input: {
  facultyProfiles: readonly AcademicStaffFacultyProfileInput[];
  leadershipUsers: readonly AcademicStaffRoleUserInput[];
  coordinatorUsers: readonly AcademicStaffRoleUserInput[];
  effectiveCampusByUser: ReadonlyMap<string, readonly string[]>;
  statusFilter: string;
  view: AcademicStaffView;
  search: string;
  page: number;
  pageSize: number;
}): {
  items: AcademicStaffDirectoryRow[];
  total: number;
  counts: AcademicStaffDirectoryCounts;
  view: AcademicStaffView;
} {
  const statusFilter = normalizeStatus(input.statusFilter || "ALL");

  type MutableEntry = {
    user_id: string;
    facultyProfile: AcademicStaffFacultyProfileInput | null;
    isAcademicHead: boolean;
    isCoordinator: boolean;
    userMeta: AcademicStaffRoleUserInput | null;
  };

  const byUser = new Map<string, MutableEntry>();
  const ensureEntry = (userId: string): MutableEntry | null => {
    const campuses = input.effectiveCampusByUser.get(userId);
    if (!campuses || campuses.length === 0) return null;
    let entry = byUser.get(userId);
    if (!entry) {
      entry = {
        user_id: userId,
        facultyProfile: null,
        isAcademicHead: false,
        isCoordinator: false,
        userMeta: null,
      };
      byUser.set(userId, entry);
    }
    return entry;
  };

  for (const fp of input.facultyProfiles) {
    if (!fp.user_id) continue;
    const entry = ensureEntry(fp.user_id);
    if (!entry) continue;
    entry.facultyProfile = fp;
  }

  for (const leader of input.leadershipUsers) {
    if (!leader.user_id) continue;
    const entry = ensureEntry(leader.user_id);
    if (!entry) continue;
    entry.isAcademicHead = true;
    if (!entry.userMeta) entry.userMeta = leader;
  }

  for (const coord of input.coordinatorUsers) {
    if (!coord.user_id) continue;
    const entry = ensureEntry(coord.user_id);
    if (!entry) continue;
    entry.isCoordinator = true;
    if (!entry.userMeta) entry.userMeta = coord;
  }

  const allStatusFiltered: AcademicStaffDirectoryRow[] = [];

  for (const entry of byUser.values()) {
    const fp = entry.facultyProfile;
    const meta = entry.userMeta;
    const effectiveStatus = fp ? normalizeStatus(fp.status) : normalizeStatus(meta?.status);
    if (statusFilter !== "ALL" && effectiveStatus !== statusFilter) {
      continue;
    }

    const roleLabels: string[] = [];
    if (entry.isAcademicHead) roleLabels.push("Academic Head");
    if (entry.isCoordinator) roleLabels.push("Program Coordinator");
    if (fp) roleLabels.push("Teaching Faculty");

    const hasTeaching = fp !== null;
    const hasLeadershipOrCoord = entry.isAcademicHead || entry.isCoordinator;
    const staffCategory: AcademicStaffCategory =
      hasTeaching && hasLeadershipOrCoord
        ? "DUAL_ROLE"
        : hasTeaching
          ? "TEACHING_FACULTY"
          : "LEADERSHIP_COORDINATOR";

    const designation = fp?.designation?.trim() || null;
    let primaryRoleLabel: string;
    if (entry.isAcademicHead && hasTeaching) {
      primaryRoleLabel = designation
        ? `Academic Head · ${designation}`
        : "Academic Head · Teaching Faculty";
    } else if (entry.isAcademicHead) {
      primaryRoleLabel = "Academic Head";
    } else if (entry.isCoordinator && hasTeaching) {
      primaryRoleLabel = designation
        ? `Program Coordinator · ${designation}`
        : "Program Coordinator · Teaching Faculty";
    } else if (entry.isCoordinator) {
      primaryRoleLabel = "Program Coordinator";
    } else {
      primaryRoleLabel = designation ?? "Teaching Faculty";
    }

    const campusIds = [...(input.effectiveCampusByUser.get(entry.user_id) ?? [])];

    allStatusFiltered.push({
      id: fp ? fp.id : `staff:${entry.user_id}`,
      user_id: entry.user_id,
      faculty_profile_id: fp?.id ?? null,
      has_teaching_profile: hasTeaching,
      staff_category: staffCategory,
      employee_id: fp?.employee_id ?? null,
      full_name: fp?.full_name || meta?.full_name || "Academic Staff",
      official_email: fp?.official_email || meta?.email || "",
      phone: fp?.phone ?? meta?.phone ?? null,
      department: fp?.department ?? null,
      designation: designation ?? (entry.isAcademicHead ? "Academic Head" : entry.isCoordinator ? "Program Coordinator" : null),
      role_labels: roleLabels,
      primary_role_label: primaryRoleLabel,
      status: effectiveStatus,
      campus_ids: campusIds,
      created_at: fp?.created_at ?? null,
      updated_at: fp?.updated_at ?? null,
    });
  }

  allStatusFiltered.sort(
    (left, right) =>
      left.full_name.localeCompare(right.full_name, undefined, { sensitivity: "base" }) ||
      left.user_id.localeCompare(right.user_id),
  );

  const counts: AcademicStaffDirectoryCounts = {
    allStaff: allStatusFiltered.length,
    teachingFaculty: allStatusFiltered.filter((row) => row.has_teaching_profile).length,
    leadershipAndCoordinators: allStatusFiltered.filter((row) =>
      row.role_labels.some((label) => label === "Academic Head" || label === "Program Coordinator"),
    ).length,
  };

  const viewRows = allStatusFiltered.filter((row) => {
    if (input.view === "teaching") return row.has_teaching_profile;
    if (input.view === "leadership") {
      return row.role_labels.some(
        (label) => label === "Academic Head" || label === "Program Coordinator",
      );
    }
    return true;
  });

  const searched = input.search.trim()
    ? viewRows.filter((row) => matchesSearch(row, input.search))
    : viewRows;

  const pageSize = Math.max(1, Math.min(100, Math.floor(input.pageSize || 25)));
  const total = searched.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(input.page || 1)));
  const offset = (safePage - 1) * pageSize;

  return {
    items: searched.slice(offset, offset + pageSize),
    total,
    counts,
    view: input.view,
  };
}
