export const ACADEMICS_PLACEMENT_COMPANIES = "/academics/super-admin/placement/companies";
export const ACADEMICS_PLACEMENT_DRIVES = "/academics/super-admin/placement/drives";

export const PLACEMENTS_COMPANIES = "/placements/companies";
export const PLACEMENTS_DRIVES = "/placements/drives";
export const PLACEMENTS_MY_DRIVES = "/placements/my-drives";
export const PLACEMENTS_DASHBOARD = "/placements/dashboard";

export function placementCompaniesPaths() {
  return [ACADEMICS_PLACEMENT_COMPANIES, PLACEMENTS_COMPANIES];
}

export function placementDrivesPaths() {
  return [ACADEMICS_PLACEMENT_DRIVES, PLACEMENTS_DRIVES];
}

export function placementDriveChildPaths(driveId: string, child: "eligibility" | "registrations" | "attendance") {
  return [
    `${ACADEMICS_PLACEMENT_DRIVES}/${driveId}/${child}`,
    `${PLACEMENTS_DRIVES}/${driveId}/${child}`,
  ];
}
