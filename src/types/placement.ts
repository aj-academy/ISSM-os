export const PLACEMENT_COMPANY_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type PlacementCompanyStatus = (typeof PLACEMENT_COMPANY_STATUSES)[number];

export const PLACEMENT_COMPANY_STATUS_LABELS: Record<PlacementCompanyStatus, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
};

export const PLACEMENT_COMPANY_AUDIT_ACTIONS = [
  "PLACEMENT_COMPANY_CREATED",
  "PLACEMENT_COMPANY_UPDATED",
  "PLACEMENT_COMPANY_STATUS_CHANGED",
] as const;
export type PlacementCompanyAuditAction = (typeof PLACEMENT_COMPANY_AUDIT_ACTIONS)[number];

export type PlacementCompany = {
  id: string;
  institution_id: string;
  company_code: string;
  company_name: string;
  industry: string | null;
  website: string | null;
  status: PlacementCompanyStatus;
  contact_person_name: string | null;
  contact_person_email: string | null;
  contact_person_mobile: string | null;
  internal_notes: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export type PlacementCompanyListItem = Pick<
  PlacementCompany,
  | "id"
  | "institution_id"
  | "company_code"
  | "company_name"
  | "industry"
  | "website"
  | "status"
  | "created_at"
  | "updated_at"
>;

export function companyAuditSnapshot(row: {
  company_code: string;
  company_name: string;
  status: string;
  industry?: string | null;
}) {
  return {
    company_code: row.company_code,
    company_name: row.company_name,
    status: row.status,
    industry: row.industry ?? null,
  };
}
