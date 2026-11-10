import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type HrEmployeeListItem = {
  id: string;
  employeeCode: string;
  fullName: string;
  officialEmail: string | null;
  employmentStatus: string;
  employmentCategory: string;
  departmentName: string | null;
  designationName: string | null;
  campusName: string | null;
  vendorEmployeeCode: string | null;
};

export type HrSchemaStatus = "READY" | "SCHEMA_NOT_APPLIED" | "ERROR";

function isMissingRelation(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: string }).code ?? "")
      : "";
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    /relation .* does not exist/i.test(message) ||
    /Could not find the table/i.test(message)
  );
}

type EmployeeRow = {
  id: string;
  employee_code: string;
  full_name: string;
  official_email: string | null;
  employment_status: string;
  employment_category: string;
  department_id: string | null;
  designation_id: string | null;
  primary_campus_id: string | null;
};

export async function listHrEmployees(opts?: {
  q?: string;
  status?: string;
}): Promise<{ status: HrSchemaStatus; employees: HrEmployeeListItem[]; message?: string }> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "Institution context is required for HR.");
  }

  let query = supabase
    .from("hr_employees")
    .select(
      "id, employee_code, full_name, official_email, employment_status, employment_category, department_id, designation_id, primary_campus_id",
    )
    .eq("institution_id", institutionId)
    .order("full_name", { ascending: true })
    .limit(200);

  if (opts?.status && opts.status !== "ALL") {
    query = query.eq("employment_status", opts.status);
  }
  if (opts?.q?.trim()) {
    const q = opts.q.trim().replace(/[%(),]/g, "");
    query = query.or(
      `full_name.ilike.%${q}%,employee_code.ilike.%${q}%,official_email.ilike.%${q}%`,
    );
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingRelation(error)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        employees: [],
        message:
          "HR schema migration is prepared but not applied to this database. DEMO ONLY / NOT PRODUCTION READY.",
      };
    }
    return { status: "ERROR", employees: [], message: error.message };
  }

  const rows = (data ?? []) as EmployeeRow[];
  const departmentIds = [...new Set(rows.map((row) => row.department_id).filter(Boolean))] as string[];
  const designationIds = [...new Set(rows.map((row) => row.designation_id).filter(Boolean))] as string[];
  const campusIds = [...new Set(rows.map((row) => row.primary_campus_id).filter(Boolean))] as string[];
  const employeeIds = rows.map((row) => row.id);

  const [departments, designations, campuses, maps] = await Promise.all([
    departmentIds.length
      ? supabase.from("hr_departments").select("id, name").in("id", departmentIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
    designationIds.length
      ? supabase.from("hr_designations").select("id, name").in("id", designationIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
    campusIds.length
      ? supabase.from("campuses").select("id, name").in("id", campusIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
    employeeIds.length
      ? supabase
          .from("hr_employee_biometric_maps")
          .select("hr_employee_id, vendor_employee_code, status")
          .eq("institution_id", institutionId)
          .in("hr_employee_id", employeeIds)
      : Promise.resolve({
          data: [] as { hr_employee_id: string; vendor_employee_code: string; status: string }[],
          error: null,
        }),
  ]);

  const departmentName = new Map((departments.data ?? []).map((row) => [row.id, row.name]));
  const designationName = new Map((designations.data ?? []).map((row) => [row.id, row.name]));
  const campusName = new Map((campuses.data ?? []).map((row) => [row.id, row.name]));
  const vendorCode = new Map<string, string>();
  for (const row of maps.data ?? []) {
    if (row.status !== "ACTIVE") continue;
    if (!vendorCode.has(row.hr_employee_id)) {
      vendorCode.set(row.hr_employee_id, row.vendor_employee_code);
    }
  }

  const employees: HrEmployeeListItem[] = rows.map((row) => ({
    id: row.id,
    employeeCode: row.employee_code,
    fullName: row.full_name,
    officialEmail: row.official_email,
    employmentStatus: row.employment_status,
    employmentCategory: row.employment_category,
    departmentName: row.department_id ? departmentName.get(row.department_id) ?? null : null,
    designationName: row.designation_id ? designationName.get(row.designation_id) ?? null : null,
    campusName: row.primary_campus_id ? campusName.get(row.primary_campus_id) ?? null : null,
    vendorEmployeeCode: vendorCode.get(row.id) ?? null,
  }));

  return { status: "READY", employees };
}

export async function listBiometricCodeMap(): Promise<Map<string, string>> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const map = new Map<string, string>();
  if (!institutionId) return map;

  const { data, error } = await supabase
    .from("hr_employee_biometric_maps")
    .select("vendor_employee_code, hr_employee_id, status")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE");

  if (error) {
    if (isMissingRelation(error)) return map;
    throw new AppError("INTERNAL_ERROR", "Unable to load biometric mappings.");
  }

  for (const row of data ?? []) {
    map.set(String(row.vendor_employee_code).toLowerCase(), row.hr_employee_id);
  }
  return map;
}
