import type { DriveWorkspaceTabKey } from "@/lib/placement/drive-workspace-nav";
import { drivePrimaryWorkspaceForTab } from "@/lib/placement/drive-workspace-nav";
import {
  PLACEMENTS_DRIVES,
  PLACEMENTS_OFFERS,
  PLACEMENTS_STUDENTS,
} from "@/lib/placement/paths";

const UUID_SOURCE =
  "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const UUID = new RegExp(`^${UUID_SOURCE}$`, "i");

export type PlacementOperationSection = "students" | "hiring" | "offers" | "overview";

const OPERATIONS = {
  "placement-students": {
    landing: PLACEMENTS_STUDENTS,
    segment: "registrations",
  },
  "placement-hiring": {
    landing: PLACEMENTS_DRIVES,
    segment: "final-selection",
  },
  "placement-offers": {
    landing: PLACEMENTS_OFFERS,
    segment: "offers",
  },
} as const;

const LANDING: Record<Exclude<PlacementOperationSection, "overview">, string> = {
  students: PLACEMENTS_STUDENTS,
  hiring: PLACEMENTS_DRIVES,
  offers: PLACEMENTS_OFFERS,
};

export function isPlacementUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function placementDriveIdFromLocation(pathname: string, search: string) {
  const match = pathname.match(
    new RegExp(`^${PLACEMENTS_DRIVES}/(${UUID_SOURCE})(?:/|$)`, "i"),
  );
  if (match?.[1]) return match[1];
  const fromQuery = new URLSearchParams(search).get("driveId");
  return isPlacementUuid(fromQuery) ? fromQuery : null;
}

/** Sidebar href for an operational item, keeping the drive already open in the URL. */
export function placementOperationalHref(key: string, pathname: string, search: string) {
  const section = OPERATIONS[key as keyof typeof OPERATIONS];
  if (!section) return null;
  const driveId = placementDriveIdFromLocation(pathname, search);
  if (key === "placement-offers" && driveId) {
    const companyId = new URLSearchParams(search).get("companyId");
    const params = new URLSearchParams({ driveId });
    if (isPlacementUuid(companyId)) {
      params.set("companyId", companyId);
    }
    return `${PLACEMENTS_OFFERS}?${params.toString()}`;
  }
  if (driveId) return `${PLACEMENTS_DRIVES}/${driveId}/${section.segment}`;
  const companyId = new URLSearchParams(search).get("companyId");
  if (isPlacementUuid(companyId)) {
    return `${section.landing}?companyId=${encodeURIComponent(companyId)}`;
  }
  return section.landing;
}

export function placementDefaultSegment(section: PlacementOperationSection) {
  if (section === "students") return "registrations";
  if (section === "hiring") return "final-selection";
  if (section === "offers") return "offers";
  return "";
}

export function placementSectionForTab(tab: DriveWorkspaceTabKey): PlacementOperationSection {
  const workspace = drivePrimaryWorkspaceForTab(tab).key;
  if (workspace === "students") return "students";
  if (workspace === "hiring") return "hiring";
  if (workspace === "outcomes") return "offers";
  return "overview";
}

export function placementSidebarKeyForTab(tab: DriveWorkspaceTabKey) {
  const section = placementSectionForTab(tab);
  if (section === "students") return "placement-students";
  if (section === "hiring") return "placement-drives";
  if (section === "offers") return "placement-offers";
  return "placement-drives";
}

/** Company change clears the drive. Drive change stays on the same section. */
export function placementContextHref(input: {
  section: PlacementOperationSection;
  companyId: string;
  driveId: string | null;
  segment: string;
}) {
  if (input.driveId && isPlacementUuid(input.driveId)) {
    return input.segment
      ? `${PLACEMENTS_DRIVES}/${input.driveId}/${input.segment}`
      : `${PLACEMENTS_DRIVES}/${input.driveId}`;
  }
  if (input.section === "overview") {
    return isPlacementUuid(input.companyId)
      ? `${PLACEMENTS_DRIVES}?companyId=${encodeURIComponent(input.companyId)}`
      : PLACEMENTS_DRIVES;
  }
  const landing = LANDING[input.section];
  return isPlacementUuid(input.companyId)
    ? `${landing}?companyId=${encodeURIComponent(input.companyId)}`
    : landing;
}
