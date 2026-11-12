import type { RoleCode, UserStatus } from "@/types/roles";

export type InstitutionStatus = "ACTIVE" | "ARCHIVED";
export type AssignmentStatus = "ACTIVE" | "INACTIVE";

export type Institution = {
  id: string;
  name: string;
  short_name: string;
  legal_name: string | null;
  timezone: string | null;
  status: InstitutionStatus;
  created_at: string;
  updated_at: string;
};

export type AppUser = {
  id: string;
  institution_id: string;
  email: string;
  /** Optional short sign-in identifier; null until assigned after migration. */
  login_username?: string | null;
  full_name: string;
  phone: string | null;
  status: UserStatus;
  disabled_at: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Role = {
  id: string;
  code: RoleCode;
  name: string;
};

export type UserRole = {
  id: string;
  user_id: string;
  role_id: string;
  status: AssignmentStatus;
  assigned_at: string;
  assigned_by: string | null;
};

export type UserRoleScope = {
  id: string;
  user_role_id: string;
  programme_id: string | null;
  batch_id: string | null;
  semester_id: string | null;
  section_id: string | null;
  department_key: string | null;
  created_at: string;
  updated_at: string;
};

export type UserModuleAccess = {
  id: string;
  institution_id: string;
  user_id: string;
  module: "ACADEMICS" | "ADMISSIONS" | "PLACEMENTS";
  status: AssignmentStatus;
  granted_by: string | null;
  created_at: string;
  updated_at: string;
};

export type AuthenticatedSession = {
  user: AppUser;
  roles: RoleCode[];
};
