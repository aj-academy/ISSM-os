import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  registrationListOffset,
  type RegistrationListQuery,
} from "@/lib/placement/registration-query";
import { sanitizeSearchTerm } from "@/lib/search";
import { registrationResponseSchema, zodFieldErrors } from "@/lib/validation/placement";
import {
  assertCanRespondToPlacementDrive,
  assertCanViewPlacementRegistrations,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  type PlacementRegistration,
  type PlacementRegistrationListItem,
  type PlacementRegistrationStatus,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

function assertDriveId(driveId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(driveId)) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
}

function mapRegistrationRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_REGISTRATION_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_REGISTRATION_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_NOT_STUDENT")) {
    throw new AppError("FORBIDDEN", "Only a student can respond to a placement drive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_STUDENT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student profile was not found.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_DRIVE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_DRIVE_NOT_OPEN")) {
    throw new AppError("VALIDATION_ERROR", "This drive is not open for registration.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_NOT_OPEN")) {
    throw new AppError("VALIDATION_ERROR", "Registration has not opened yet.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_CLOSED")) {
    throw new AppError("VALIDATION_ERROR", "The registration deadline has passed.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_NOT_ELIGIBLE")) {
    throw new AppError("FORBIDDEN", "You are not eligible for this drive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_ELIGIBILITY_STALE")) {
    throw new AppError("VALIDATION_ERROR", "Eligibility for this drive is no longer current.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_ALREADY_RESPONDED")) {
    throw new AppError("CONFLICT", "You have already responded to this drive.");
  }
  if (message.includes("PLACEMENT_REGISTRATION_INVALID_RESPONSE")) {
    throw new AppError("VALIDATION_ERROR", "Choose Registered or Not interested.");
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "You have already responded to this drive.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapRegistration(row: Record<string, unknown>): PlacementRegistration {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    eligibility_generation_id: String(row.eligibility_generation_id),
    status: String(row.status) as PlacementRegistrationStatus,
    responded_at: String(row.responded_at),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function loadStudentProfile(supabase: Authed, userId: string) {
  const { data, error } = await supabase
    .from("student_profiles")
    .select("id, institution_id, status, register_number, full_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("Placement registration student profile lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data;
}

export async function respondToPlacementDrive(input: unknown) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  const parsed = registrationResponseSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("respond_to_placement_drive", {
    p_drive_id: parsed.data.driveId,
    p_response: parsed.data.response,
  });
  if (error) {
    mapRegistrationRpcError(error);
  }
  return mapRegistration((data ?? {}) as Record<string, unknown>);
}

export async function getStudentPlacementRegistration(driveId: string) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  assertDriveId(driveId);
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile) {
    return null;
  }
  const { data, error } = await supabase
    .from("placement_registrations")
    .select("*")
    .eq("drive_id", driveId)
    .eq("student_id", profile.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Placement registration self lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data ? mapRegistration(data as Record<string, unknown>) : null;
}

export type StudentEligibleDriveRow = {
  drive_id: string;
  drive_code: string;
  title: string;
  company_name: string;
  status: "OPEN";
  registration_opens_at: string | null;
  registration_deadline: string | null;
  drive_start_at: string | null;
  rule_version: number;
  existing_response: PlacementRegistrationStatus | null;
};

export async function listStudentEligibleOpenDrives() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanRespondToPlacementDrive(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile || profile.status !== "ACTIVE") {
    return [] as StudentEligibleDriveRow[];
  }

  const { data: openDrives, error: driveError } = await supabase
    .from("placement_drives")
    .select(
      "id, drive_code, title, status, registration_opens_at, registration_deadline, drive_start_at, placement_companies!placement_drives_company_id_fkey(company_name)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("status", "OPEN")
    .order("registration_deadline", { ascending: true });
  if (driveError) {
    logger.error("Placement eligible drive list failed", { code: driveError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const now = new Date().toISOString();
  const registrationWindowDrives = (openDrives ?? []).filter(
    (drive) =>
      drive.registration_opens_at &&
      drive.registration_deadline &&
      drive.registration_opens_at <= now &&
      drive.registration_deadline >= now,
  );
  if (registrationWindowDrives.length === 0) {
    return [] as StudentEligibleDriveRow[];
  }

  const driveIds = registrationWindowDrives.map((drive) => drive.id);
  const institutionId = session.user.institution_id;

  const [
    { data: snapshotRows, error: snapshotError },
    { data: generationRows, error: generationError },
    { data: registrationRows, error: registrationError },
  ] = await Promise.all([
    supabase
      .from("placement_eligibility_snapshots")
      .select("drive_id, rule_version")
      .in("drive_id", driveIds)
      .eq("institution_id", institutionId)
      .eq("student_id", profile.id)
      .eq("eligible", true),
    supabase
      .from("placement_eligibility_generations")
      .select("drive_id, rule_version")
      .in("drive_id", driveIds)
      .eq("institution_id", institutionId),
    supabase
      .from("placement_registrations")
      .select("drive_id, status")
      .in("drive_id", driveIds)
      .eq("student_id", profile.id),
  ]);
  if (snapshotError) {
    logger.error("Placement eligible snapshot lookup failed", { code: snapshotError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (generationError) {
    logger.error("Placement eligible generation lookup failed", { code: generationError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (registrationError) {
    logger.error("Placement eligible registration lookup failed", { code: registrationError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const latestSnapshotRuleByDrive = new Map<string, number>();
  for (const row of snapshotRows ?? []) {
    const driveId = String(row.drive_id);
    const ruleVersion = Number(row.rule_version);
    const existing = latestSnapshotRuleByDrive.get(driveId);
    if (existing === undefined || ruleVersion > existing) {
      latestSnapshotRuleByDrive.set(driveId, ruleVersion);
    }
  }

  const latestGenerationRuleByDrive = new Map<string, number>();
  for (const row of generationRows ?? []) {
    const driveId = String(row.drive_id);
    const ruleVersion = Number(row.rule_version);
    const existing = latestGenerationRuleByDrive.get(driveId);
    if (existing === undefined || ruleVersion > existing) {
      latestGenerationRuleByDrive.set(driveId, ruleVersion);
    }
  }

  const registrationStatusByDrive = new Map<string, PlacementRegistrationStatus>();
  for (const row of registrationRows ?? []) {
    registrationStatusByDrive.set(String(row.drive_id), String(row.status) as PlacementRegistrationStatus);
  }

  const rows: StudentEligibleDriveRow[] = [];
  for (const drive of registrationWindowDrives) {
    const driveId = String(drive.id);
    const snapshotRuleVersion = latestSnapshotRuleByDrive.get(driveId);
    if (snapshotRuleVersion === undefined) continue;

    const currentGenerationRule = latestGenerationRuleByDrive.get(driveId);
    if (currentGenerationRule === undefined || currentGenerationRule !== snapshotRuleVersion) {
      continue;
    }

    const companyNested = (drive as { placement_companies?: unknown }).placement_companies;
    const companyRec = (
      Array.isArray(companyNested) ? companyNested[0] : companyNested
    ) as { company_name?: string } | undefined;

    const existingStatus = registrationStatusByDrive.get(driveId);
    rows.push({
      drive_id: driveId,
      drive_code: String(drive.drive_code),
      title: String(drive.title),
      company_name: companyRec?.company_name ? String(companyRec.company_name) : "",
      status: "OPEN",
      registration_opens_at: drive.registration_opens_at,
      registration_deadline: drive.registration_deadline,
      drive_start_at: drive.drive_start_at == null ? null : String(drive.drive_start_at),
      rule_version: snapshotRuleVersion,
      existing_response: existingStatus ?? null,
    });
  }
  return rows;
}

export async function listPlacementRegistrations(query: RegistrationListQuery) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const from = registrationListOffset(query);
  let request = supabase
    .from("placement_registrations")
    .select(
      "id, drive_id, student_id, status, responded_at, eligibility_generation_id, student_profiles(register_number, full_name), placement_drives(drive_code, title, placement_companies!placement_drives_company_id_fkey(company_name))",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .order("responded_at", { ascending: false })
    .range(from, from + query.pageSize - 1);

  if (query.driveId) {
    assertDriveId(query.driveId);
    request = request.eq("drive_id", query.driveId);
  }
  if (query.filter !== "ALL") {
    request = request.eq("status", query.filter);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    request = request.or(`register_number.ilike.%${term}%,full_name.ilike.%${term}%`, {
      referencedTable: "student_profiles",
    });
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Placement registration admin list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const items: PlacementRegistrationListItem[] = (data ?? []).map((row) => {
    const nestedStudent = row.student_profiles as
      | { register_number?: string; full_name?: string }
      | { register_number?: string; full_name?: string }[]
      | null;
    const student = Array.isArray(nestedStudent) ? nestedStudent[0] : nestedStudent;
    const nestedDrive = row.placement_drives as
      | {
          drive_code?: string;
          title?: string;
          placement_companies?: { company_name?: string } | { company_name?: string }[] | null;
        }
      | {
          drive_code?: string;
          title?: string;
          placement_companies?: { company_name?: string } | { company_name?: string }[] | null;
        }[]
      | null;
    const drive = Array.isArray(nestedDrive) ? nestedDrive[0] : nestedDrive;
    const nestedCompany = drive?.placement_companies ?? null;
    const company = Array.isArray(nestedCompany) ? nestedCompany[0] : nestedCompany;
    return {
      id: String(row.id),
      drive_id: String(row.drive_id),
      student_id: String(row.student_id),
      status: String(row.status) as PlacementRegistrationStatus,
      responded_at: String(row.responded_at),
      eligibility_generation_id: String(row.eligibility_generation_id),
      student_profiles: student
        ? {
            register_number: String(student.register_number ?? ""),
            full_name: String(student.full_name ?? ""),
          }
        : null,
      placement_drives: drive
        ? {
            drive_code: String(drive.drive_code ?? ""),
            title: String(drive.title ?? ""),
            placement_companies: company ? { company_name: String(company.company_name ?? "") } : null,
          }
        : null,
    };
  });
  return { items, total: count ?? 0 };
}
