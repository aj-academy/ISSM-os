import type {
  PlacementAssessmentOutcome,
  PlacementCompanyStatus,
  PlacementDriveStatus,
  PlacementJoiningStatus,
  PlacementOfferStatus,
} from "@/types/placement";

/** Rate helper: null means N/A (zero denominator). Never NaN/Infinity. */
export type PlacementReportRate = number | null;

export type PlacementDateBasis =
  | "drive_start_at"
  | "drive_created_at"
  | "offer_date"
  | "actual_joining_date"
  | "expected_joining_date"
  | "joining_finalized_at";

export type PlacementReportDashboardSummary = {
  companies: number;
  activeCompanies: number;
  drives: number;
  eligibleParticipation: number;
  registeredParticipation: number;
  presentParticipation: number;
  finalSelectedParticipation: number;
  offersIssued: number;
  acceptedOffers: number;
  currentlyPublishedOffers: number;
  declinedOffers: number;
  withdrawnOffers: number;
  expiredOffers: number;
  awaitingJoining: number;
  joined: number;
  notJoined: number;
  uniqueStudentsWithOffers: number;
  uniqueStudentsWithAcceptedOffers: number;
  uniqueStudentsJoined: number;
  rates: {
    offerAcceptanceRate: PlacementReportRate;
    joiningConversionRate: PlacementReportRate;
    uniqueStudentJoiningRate: PlacementReportRate;
    registrationParticipationRate: PlacementReportRate;
    attendanceParticipationRate: PlacementReportRate;
    finalSelectionConversionRate: PlacementReportRate;
  };
};

export type PlacementCompanyReportRow = {
  company_id: string;
  company_name: string;
  company_status: PlacementCompanyStatus;
  drive_count: number;
  eligible_students: number;
  registered_students: number;
  present_students: number;
  final_selected_students: number;
  offers_issued: number;
  offers_accepted: number;
  awaiting_joining: number;
  joined: number;
  not_joined: number;
};

export type PlacementDriveReportRow = {
  drive_id: string;
  drive_code: string;
  drive_title: string;
  company_id: string;
  company_name: string;
  job_role: string;
  location: string;
  drive_status: PlacementDriveStatus;
  drive_start_at: string | null;
  eligible_students: number;
  registered_students: number;
  present_students: number;
  final_selected_students: number;
  offers_issued: number;
  offers_accepted: number;
  awaiting_joining: number;
  joined: number;
  not_joined: number;
};

export type PlacementJourneyOfferSummary = {
  offer_id: string;
  status: PlacementOfferStatus;
  published_at: string | null;
  offer_date: string | null;
  expected_joining_date: string | null;
  joining: {
    joining_id: string;
    status: PlacementJoiningStatus;
    actual_joining_date: string | null;
    finalized_at: string | null;
  } | null;
};

export type PlacementStudentJourneyRow = {
  student_id: string;
  full_name: string;
  register_number: string;
  drive_id: string;
  drive_code: string;
  drive_title: string;
  company_id: string;
  company_name: string;
  eligibility: "ELIGIBLE" | "NOT_ELIGIBLE" | "NONE";
  registration: "REGISTERED" | "NOT_INTERESTED" | "NONE";
  attendance: "PRESENT" | "ABSENT" | "NONE";
  assessment: PlacementAssessmentOutcome | "NO_ASSESSMENT";
  selection_summary: string | null;
  final_selection: "SELECTED" | "NOT_SELECTED" | "WAITLISTED" | "WITHDRAWN" | "NONE";
  offer_count: number;
  offers: PlacementJourneyOfferSummary[];
};

export type PlacementReportPaginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

/** Funnel totals for the selected reporting period. Counts follow existing P12 drive rows. */
export type PlacementReportPeriodSummary = {
  drives: number;
  eligible: number;
  registered: number;
  present: number;
  finalSelected: number;
  offersIssued: number;
  accepted: number;
  awaitingJoining: number;
  joined: number;
  notJoined: number;
};

export type PlacementReportFilterOptions = {
  companies: { id: string; name: string }[];
  drives: { id: string; code: string; title: string; company_id: string }[];
};

export type PlacementReportFilters = {
  dateFrom: string | null;
  dateTo: string | null;
  companyId: string | null;
  driveId: string | null;
  companyStatus: PlacementCompanyStatus | "ALL";
  driveStatus: PlacementDriveStatus | "ALL";
  offerStatus: PlacementOfferStatus | "ALL";
  joiningStatus: PlacementJoiningStatus | "ALL";
  search: string;
  page: number;
  pageSize: number;
};
