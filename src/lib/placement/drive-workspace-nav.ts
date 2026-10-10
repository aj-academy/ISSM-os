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

/** Visible tabs in the simplified Placements drive shell (deep links stay on hidden routes). */
export const DRIVE_SIMPLIFIED_SHELL_TABS = [
  { tab: "overview" as const, label: "Overview" },
  { tab: "registrations" as const, label: "Participants" },
  { tab: "attendance" as const, label: "Attendance" },
  { tab: "selection-stages" as const, label: "Recruitment Stages" },
  { tab: "final-selection" as const, label: "Final Selection" },
];

export type DriveSimplifiedShellTabKey = (typeof DRIVE_SIMPLIFIED_SHELL_TABS)[number]["tab"];

export function driveSimplifiedShellHighlightTab(
  activeTab: DriveWorkspaceTabKey,
): DriveSimplifiedShellTabKey | null {
  if (activeTab === "overview") return "overview";
  if (activeTab === "eligibility" || activeTab === "registrations") return "registrations";
  if (activeTab === "attendance") return "attendance";
  if (
    activeTab === "assessments" ||
    activeTab === "selection-stages" ||
    activeTab === "interviews"
  ) {
    return "selection-stages";
  }
  if (activeTab === "final-selection") return "final-selection";
  return null;
}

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
    label: "Recruitment",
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
  "selection-stages": "Stages",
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
      { tab: "selection-stages" as const, label: "Stages" },
      { tab: "final-selection" as const, label: "Final Result" },
    ];
  }
  if (workspaceKey === "outcomes") {
    return [{ tab: "offers" as const, label: "Offers & Joining" }];
  }
  return [];
}
