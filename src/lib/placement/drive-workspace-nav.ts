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

/** Primary staff navigation. Existing routes stay behind these four workspaces. */
export const DRIVE_PRIMARY_WORKSPACES = [
  {
    key: "overview",
    label: "Overview",
    hrefTab: "overview",
    tabs: ["overview"],
  },
  {
    key: "students",
    label: "Students",
    hrefTab: "registrations",
    tabs: ["eligibility", "registrations", "attendance"],
  },
  {
    key: "hiring",
    label: "Hiring Journey",
    hrefTab: "selection-stages",
    tabs: ["assessments", "selection-stages", "interviews", "final-selection"],
  },
  {
    key: "outcomes",
    label: "Offers & joining",
    hrefTab: "offers",
    tabs: ["offers", "joining"],
  },
] as const;

export type DrivePrimaryWorkspaceKey = (typeof DRIVE_PRIMARY_WORKSPACES)[number]["key"];

const SECONDARY_LABELS: Partial<Record<DriveWorkspaceTabKey, string>> = {
  eligibility: "Eligibility",
  registrations: "Registration",
  attendance: "Attendance",
  assessments: "Assessments",
  "selection-stages": "Hiring rounds",
  interviews: "Interviews",
  "final-selection": "Final result",
  offers: "Offers",
  joining: "Joining",
};

export function drivePrimaryWorkspaceForTab(tab: DriveWorkspaceTabKey) {
  return (
    DRIVE_PRIMARY_WORKSPACES.find((workspace) =>
      (workspace.tabs as readonly string[]).includes(tab),
    ) ?? DRIVE_PRIMARY_WORKSPACES[0]
  );
}

export function driveSecondaryLabel(tab: DriveWorkspaceTabKey) {
  return SECONDARY_LABELS[tab] ?? tab;
}

/** Business modes inside a primary workspace. Interviews stay inside a round. */
export function driveWorkspaceModes(workspaceKey: DrivePrimaryWorkspaceKey) {
  if (workspaceKey === "students") {
    return [
      { tab: "eligibility" as const, label: "Candidate Pool" },
      { tab: "registrations" as const, label: "Students" },
      { tab: "attendance" as const, label: "Attendance" },
    ];
  }
  if (workspaceKey === "hiring") {
    return [
      { tab: "selection-stages" as const, label: "Rounds" },
      { tab: "assessments" as const, label: "Company tests" },
      { tab: "final-selection" as const, label: "Final Result" },
    ];
  }
  if (workspaceKey === "outcomes") {
    return [{ tab: "offers" as const, label: "Offers & Joining" }];
  }
  return [];
}
