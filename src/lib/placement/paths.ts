export const ACADEMICS_PLACEMENT_COMPANIES = "/academics/admin/placement/companies";
export const ACADEMICS_PLACEMENT_DRIVES = "/academics/admin/placement/drives";

export const PLACEMENTS_COMPANIES = "/placements/companies";
export const PLACEMENTS_DRIVES = "/placements/drives";
export const PLACEMENTS_STUDENTS = "/placements/students";
export const PLACEMENTS_STUDENT_DATA = "/placements/student-data";
export const PLACEMENTS_HIRING_JOURNEY = "/placements/hiring-journey";
export const PLACEMENTS_OFFERS = "/placements/offers";
export const PLACEMENTS_MY_DRIVES = "/placements/my-drives";
export const PLACEMENTS_MY_ASSESSMENTS = "/placements/my-assessments";
export const PLACEMENTS_MY_SELECTION_STATUS = "/placements/my-selection-status";
export const PLACEMENTS_MY_OFFERS = "/placements/my-offers";
export const PLACEMENTS_DASHBOARD = "/placements/dashboard";
export const PLACEMENTS_REPORTS = "/placements/reports";
export const PLACEMENTS_TEAM = "/placements/team";

export function placementCompaniesPaths() {
  return [ACADEMICS_PLACEMENT_COMPANIES, PLACEMENTS_COMPANIES];
}

export function placementDrivesPaths() {
  return [ACADEMICS_PLACEMENT_DRIVES, PLACEMENTS_DRIVES];
}

/**
 * Manage/overview href from a drives list. Academics admin has no drive overview
 * route, so those list rows open the placements shell instead.
 */
export function placementDriveManageHref(driveId: string, listBasePath: string = PLACEMENTS_DRIVES) {
  if (listBasePath === ACADEMICS_PLACEMENT_DRIVES) {
    return `${PLACEMENTS_DRIVES}/${driveId}`;
  }
  return `${listBasePath}/${driveId}`;
}

export function placementDriveChildPaths(
  driveId: string,
  child:
    | "eligibility"
    | "registrations"
    | "attendance"
    | "assessments"
    | "selection-stages"
    | "interviews"
    | "final-selection"
    | "offers"
    | "joining",
) {
  return [
    `${ACADEMICS_PLACEMENT_DRIVES}/${driveId}/${child}`,
    `${PLACEMENTS_DRIVES}/${driveId}/${child}`,
  ];
}
