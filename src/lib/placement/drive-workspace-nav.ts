import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";

export const DRIVE_WORKSPACE_TABS = [
  { key: "overview", label: "Overview", segment: "" },
  { key: "eligibility", label: "Eligibility", segment: "eligibility" },
  { key: "registrations", label: "Registrations", segment: "registrations" },
  { key: "attendance", label: "Attendance", segment: "attendance" },
  { key: "assessments", label: "Assessments", segment: "assessments" },
  { key: "selection-stages", label: "Selection Stages", segment: "selection-stages" },
  { key: "interviews", label: "Interviews", segment: "interviews" },
  { key: "final-selection", label: "Final Selection", segment: "final-selection" },
  { key: "offers", label: "Offers", segment: "offers" },
  { key: "joining", label: "Joining", segment: "joining" },
] as const;

export type DriveWorkspaceTabKey = (typeof DRIVE_WORKSPACE_TABS)[number]["key"];

export function driveWorkspaceHref(
  driveId: string,
  tab: DriveWorkspaceTabKey,
  basePath: string = PLACEMENTS_DRIVES,
) {
  const entry = DRIVE_WORKSPACE_TABS.find((item) => item.key === tab);
  if (!entry || !entry.segment) {
    return `${basePath}/${driveId}`;
  }
  return `${basePath}/${driveId}/${entry.segment}`;
}

export function driveWorkspaceTabs(driveId: string, basePath: string = PLACEMENTS_DRIVES) {
  return DRIVE_WORKSPACE_TABS.map((tab) => ({
    key: tab.key,
    label: tab.label,
    href: driveWorkspaceHref(driveId, tab.key, basePath),
  }));
}
