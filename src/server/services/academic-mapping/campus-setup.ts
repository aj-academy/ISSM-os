import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import type {
  AcademicHouseRecord,
  AcademicHouseStudentRow,
  CampusFacultyOption,
  ClassTeacherSnapshot,
  HouseAssignableStudentOption,
  HouseMentorSnapshot,
  SectionClassTeacherDetail,
  SetupCampus,
} from "@/types/academic-campus-setup";
import {
  assertCanManageAcademicMasters,
  canReadAcademicMasters,
} from "@/server/authz/academic-masters";
import { hasAnyRole, type RoleCode } from "@/types/roles";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { ensureVerifiedTestScopeMemberships } from "@/server/identity/ensure-test-scope-membership";
import type { MasterOptionsPayload } from "@/server/services/academic-masters/list";
import {
  excludeHiddenIds,
  loadCampusHiddenAcademicSetupIds,
} from "@/server/services/academic-masters/campus-visibility";

type DbError = { code?: string; message?: string };

/**
 * A date-only close date means the end of that civil day in the institution zone
 * (Asia/Kolkata, fixed +05:30), not UTC; UTC end-of-day displays as the next IST day.
 */
function closeEffectiveToIso(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return new Date().toISOString();
  return new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.000+05:30` : trimmed,
  ).toISOString();
}

function configuredOrThrow() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

/** Reads a campus id from a form payload. Empty means the server must derive it. */
export function readClientCampusId(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const record = input as Record<string, unknown>;
  const raw = record.campusId ?? record.campus_id;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** A client campus may be omitted. A different campus is denied. */
export function assertClientCampusMatches(actorCampusId: string, clientCampusId?: string | null) {
  if (!actorCampusId) {
    throw new AppError("VALIDATION_ERROR", "Select a campus before this change.");
  }
  const client = clientCampusId?.trim() ?? "";
  if (client && client !== actorCampusId) {
    throw new AppError("FORBIDDEN", "You cannot use a campus that differs from the selected campus.");
  }
}

/**
 * Normal setup lists hide legacy null-campus rows and every other campus.
 * Null is not access.
 */
export function visibleInNormalSetupList(
  rowCampusId: string | null | undefined,
  actorCampusId: string,
): boolean {
  return rowCampusId != null && rowCampusId === actorCampusId;
}

/** Section campus is the batch campus. There is no independent section campus. */
export function inheritSectionCampus(input: {
  actorCampusId: string;
  batchCampusId: string | null | undefined;
  clientCampusId?: string | null;
}): string {
  assertClientCampusMatches(input.actorCampusId, input.clientCampusId);
  if (!input.batchCampusId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The programme cohort has no campus, so a section cannot be added.",
    );
  }
  if (input.batchCampusId !== input.actorCampusId) {
    throw new AppError("FORBIDDEN", "That programme cohort belongs to another campus.");
  }
  return input.batchCampusId;
}

/** Maps database campus and house errors. Returns false when the error is unrelated. */
export function mapCampusSetupError(error: DbError | null | undefined): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  if (message.includes("CAMPUS_IMMUTABLE")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Campus cannot change after dependent records exist.",
    );
  }
  if (message.includes("HOUSE_DELETE_FORBIDDEN")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete this house while protected house rules still apply.",
    );
  }
  if (message.includes("SETUP_DELETE_INSTITUTION_SCOPE_FORBIDDEN")) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage this institution-wide Academic Setup record.",
    );
  }
  if (message.includes("SETUP_DELETE_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have permission to manage this record.");
  }
  if (message.includes("SETUP_DELETE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "That Academic Setup record was not found.");
  }
  if (message.includes("SETUP_DELETE_CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "This record belongs to another campus.");
  }
  if (message.includes("SETUP_DELETE_CAMPUS_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Select a campus before deleting this Academic Setup record.");
  }
  if (message.includes("SETUP_RESTORE_INSTITUTION_SCOPE_FORBIDDEN")) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to restore this institution-wide Academic Setup record.",
    );
  }
  if (message.includes("SETUP_RESTORE_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have permission to restore this record.");
  }
  if (message.includes("SETUP_RESTORE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "That deleted Academic Setup record was not found.");
  }
  if (message.includes("SETUP_RESTORE_CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "This record belongs to another campus.");
  }
  if (message.includes("SETUP_RESTORE_CAMPUS_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Select a campus before restoring this Academic Setup record.");
  }
  if (message.includes("SETUP_RESTORE_CONFLICT")) {
    throw new AppError(
      "CONFLICT",
      "Cannot restore because an active record with the same code or name already exists.",
    );
  }
  if (
    message.includes("SETUP_RESTORE_PARENT_MISSING") ||
    message.includes("SETUP_RESTORE_PARENT_DELETED")
  ) {
    throw new AppError(
      "CONFLICT",
      "Cannot restore because a required parent Academic Setup record is missing or still deleted.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_STUDENTS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because active students are assigned to this house. Reassign those students first.",
    );
  }
  if (message.includes("SETUP_DELETE_HAS_MENTORS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot delete because an active mentor is assigned to this house. Close that assignment first.",
    );
  }
  if (message.includes("HOUSE_HAS_ACTIVE_STUDENTS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot deactivate this house while active students are assigned to it. Reassign those students first.",
    );
  }
  if (message.includes("HOUSE_HAS_ACTIVE_MENTORS")) {
    throw new AppError(
      "CONFLICT",
      "Cannot deactivate this house while an active mentor is assigned to it.",
    );
  }
  if (message.includes("HOUSE_CODE_IMMUTABLE")) {
    throw new AppError("VALIDATION_ERROR", "House code cannot change.");
  }
  if (message.includes("HOUSE_CODE_INVALID")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "House code must use letters, numbers, and underscores.",
    );
  }
  if (message.includes("HOUSE_NAME_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "House name is required.");
  }
  if (message.includes("HOUSE_STATUS_INVALID")) {
    throw new AppError("VALIDATION_ERROR", "House status must be active or inactive.");
  }
  if (message.includes("HOUSE_INACTIVE")) {
    throw new AppError("VALIDATION_ERROR", "Activate the house before assigning a mentor.");
  }
  if (message.includes("HOUSE_NOT_FOUND")) {
    throw new AppError("FORBIDDEN", "That house is not available on your campus.");
  }
  if (message.includes("SECTION_NOT_FOUND")) {
    throw new AppError("FORBIDDEN", "That section is not available on your campus.");
  }
  if (message.includes("CLASS_TEACHER_ASSIGNMENT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "That class teacher assignment was not found.");
  }
  if (message.includes("MENTOR_ASSIGNMENT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "That mentor assignment was not found.");
  }
  if (message.includes("DATA_CLASS_FORBIDDEN")) {
    throw new AppError(
      "FORBIDDEN",
      "This change was blocked by TEST/REAL data isolation.",
    );
  }
  if (message.includes("DATA_CLASS_MISMATCH")) {
    throw new AppError(
      "FORBIDDEN",
      "TEST and REAL faculty cannot replace each other's assignments.",
    );
  }
  if (message.includes("FACULTY_NOT_ACADEMICS")) {
    throw new AppError("VALIDATION_ERROR", "Choose an Academics faculty member on this campus.");
  }
  if (message.includes("CAMPUS_MISMATCH")) {
    throw new AppError("FORBIDDEN", "That record belongs to another campus.");
  }
  if (message.includes("CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot use another campus.");
  }
  if (message.includes("CAMPUS_REQUIRED") || message.includes("CAMPUS_CONTEXT_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Select a campus before this change.");
  }
  if (message.includes("CAMPUS_INACTIVE")) {
    throw new AppError("VALIDATION_ERROR", "That campus is inactive.");
  }
  if (message.includes("CAMPUS_NOT_FOUND")) {
    throw new AppError("FORBIDDEN", "That campus is not available.");
  }
  if (message.includes("CAMPUS_INSTITUTION_MISMATCH")) {
    throw new AppError("VALIDATION_ERROR", "That campus is not part of this institution.");
  }
  if (error.code === "23505") {
    throw new AppError("CONFLICT", "A record with this code or name already exists.");
  }
  if (
    message.includes("TEST actors cannot modify unclassified institutional records") ||
    (error.code === "42501" && /unclassified/i.test(message))
  ) {
    throw new AppError(
      "FORBIDDEN",
      "An existing Class Teacher, Mentor, or related assignment is unclassified (missing scope). Your TEST workspace cannot close or replace it until that record receives a verified TEST scope correction. Historical assignment rows are preserved.",
    );
  }
  if (message.includes("TEST actors cannot") || (error.code === "42501" && /TEST/i.test(message))) {
    throw new AppError(
      "FORBIDDEN",
      "This change was blocked by TEST/REAL isolation. Confirm the target records belong to your authorized TEST workspace.",
    );
  }
  return false;
}

function throwDb(error: DbError, label: string): never {
  logger.error(label, { code: error.code });
  // Known RPC/SQL markers throw a specific AppError inside mapCampusSetupError.
  mapCampusSetupError(error);

  const raw = String(error.message ?? "").trim();
  const sanitized = raw
    .replace(/password[^,\s]*/gi, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "[redacted]")
    .slice(0, 240);
  const code = error.code ? ` (${error.code})` : "";
  throw new AppError(
    "INTERNAL_ERROR",
    sanitized
      ? `Academic setup could not be saved${code}: ${sanitized}`
      : `Academic setup could not be saved${code}. Check campus context, faculty eligibility, and TEST scope access.`,
  );
}

/**
 * Campus for Academic Setup writes and lists.
 * Non-GSA campus comes from the single ACTIVE assignment.
 * GSA campus is the validated selected campus. A differing client id is denied.
 */
export async function resolveSetupCampus(clientCampusId?: string | null): Promise<SetupCampus> {
  configuredOrThrow();
  const campusId = await resolveActorCampusId();
  assertClientCampusMatches(campusId, clientCampusId);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("campuses")
    .select("id, code, name, status")
    .eq("id", campusId)
    .maybeSingle();
  if (error) {
    logger.error("Setup campus lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Campus could not be loaded.");
  }
  if (!data || data.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Select a campus before this change.");
  }
  return {
    id: data.id as string,
    code: String(data.code ?? ""),
    name: String(data.name ?? "Campus"),
  };
}

function assertCanReadCampusSetup(roles: RoleCode[]) {
  if (canReadAcademicMasters(roles) || hasAnyRole(roles, ["FACULTY"])) return;
  throw new AppError("FORBIDDEN", "You do not have access to academic setup.");
}

async function requireReader() {
  configuredOrThrow();
  const session = await requireActiveUser();
  assertCanReadCampusSetup(session.roles);
  const campus = await resolveSetupCampus();
  return { session, campus };
}

/**
 * List-path campus id only — skips `campuses` row fetch used for chrome labels.
 * Session-stamped single ACTIVE campus preferred (0ms); otherwise resolveActorCampusId.
 */
async function requireReaderCampusId(prefetchedSession?: SessionUser) {
  configuredOrThrow();
  const session = prefetchedSession ?? (await requireActiveUser());
  assertCanReadCampusSetup(session.roles);
  let campusId: string | null = null;
  if (session.activeCampusIds?.length === 1) {
    campusId = session.activeCampusIds[0] ?? null;
  } else {
    campusId = await resolveActorCampusId();
  }
  if (!campusId) {
    throw new AppError("FORBIDDEN", "Your campus assignment is required before listing sections.");
  }
  return {
    session,
    campus: { id: campusId, code: "", name: "" } satisfies SetupCampus,
  };
}

async function requireManager(clientCampusId?: string | null) {
  configuredOrThrow();
  const session = await requireActiveUser();
  assertCanManageAcademicMasters(session.roles);
  const campus = await resolveSetupCampus(clientCampusId);
  return { session, campus };
}

function denyCrossCampus(kind: "house" | "section"): never {
  throw new AppError(
    "FORBIDDEN",
    kind === "house"
      ? "That house is not available on your campus."
      : "That section is not available on your campus.",
  );
}

async function loadHouseRow(houseId: string, campusId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_houses")
    .select("id, campus_id, code, name, status, display_order")
    .eq("id", houseId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    logger.error("House lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "House could not be loaded.");
  }
  if (!data || !visibleInNormalSetupList(data.campus_id as string | null, campusId)) {
    denyCrossCampus("house");
  }
  return data;
}

async function loadSectionRow(sectionId: string, campusId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("sections")
    .select("id, name, campus_id, batch_id, status")
    .eq("id", sectionId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    logger.error("Section lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Section could not be loaded.");
  }
  if (!data || !visibleInNormalSetupList(data.campus_id as string | null, campusId)) {
    denyCrossCampus("section");
  }
  return data;
}

function asMentor(
  row: {
    id: string;
    faculty_user_id: string;
    effective_from: string;
    effective_to: string | null;
    status: string;
  },
  names: Map<string, string>,
): HouseMentorSnapshot {
  return {
    assignmentId: row.id,
    facultyUserId: row.faculty_user_id,
    facultyName: names.get(row.faculty_user_id) ?? "Faculty",
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    status: row.status === "CLOSED" ? "CLOSED" : "ACTIVE",
  };
}

export async function listAcademicHouses(): Promise<AcademicHouseRecord[]> {
  const { campus } = await requireReader();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_houses")
    .select("id, campus_id, code, name, status, display_order")
    .eq("campus_id", campus.id)
    .is("deleted_at", null)
    .order("display_order", { ascending: true })
    .order("name", { ascending: true })
    .limit(200);
  if (error) {
    logger.error("House list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Houses could not be loaded.");
  }

  const houses = (data ?? []).filter((row) =>
    visibleInNormalSetupList(row.campus_id as string | null, campus.id),
  );
  const houseIds = houses.map((row) => row.id as string);
  const studentCount = new Map<string, number>();
  const mentorsByHouse = new Map<string, HouseMentorSnapshot[]>();

  if (houseIds.length > 0) {
    const [students, mentors] = await Promise.all([
      supabase
        .from("student_house_assignments")
        .select("house_id")
        .eq("status", "ACTIVE")
        .in("house_id", houseIds)
        .limit(5000),
      supabase
        .from("academic_house_mentor_assignments")
        .select("id, house_id, faculty_user_id, effective_from, effective_to, status")
        .in("house_id", houseIds)
        .order("effective_from", { ascending: false })
        .limit(500),
    ]);
    if (students.error) {
      logger.error("House student count failed", { code: students.error.code });
      throw new AppError("INTERNAL_ERROR", "Houses could not be loaded.");
    }
    for (const row of students.data ?? []) {
      const houseId = row.house_id as string;
      studentCount.set(houseId, (studentCount.get(houseId) ?? 0) + 1);
    }
    // Mentor enrichment is optional — a transient 25P02/57014 must not blank the houses desk.
    if (mentors.error) {
      logger.warn("House mentor list failed; continuing without mentor snapshots", {
        code: mentors.error.code,
      });
    } else {
      const facultyIds = [
        ...new Set((mentors.data ?? []).map((row) => row.faculty_user_id as string)),
      ];
      const names = await loadUserNames(facultyIds);
      for (const row of mentors.data ?? []) {
        const houseId = row.house_id as string;
        const list = mentorsByHouse.get(houseId) ?? [];
        list.push(
          asMentor(
            {
              id: row.id as string,
              faculty_user_id: row.faculty_user_id as string,
              effective_from: row.effective_from as string,
              effective_to: (row.effective_to as string | null) ?? null,
              status: row.status as string,
            },
            names,
          ),
        );
        mentorsByHouse.set(houseId, list);
      }
    }
  }

  return houses.map((row) => {
    const history = mentorsByHouse.get(row.id as string) ?? [];
    const current = history.find((item) => item.status === "ACTIVE") ?? null;
    return {
      id: row.id as string,
      campusId: campus.id,
      campusName: campus.name,
      code: row.code as string,
      name: row.name as string,
      status: row.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
      displayOrder: Number(row.display_order ?? 0),
      studentCount: studentCount.get(row.id as string) ?? 0,
      mentor: current,
      mentorHistory: history.filter((item) => item.status === "CLOSED"),
    };
  });
}

async function loadUserNames(userIds: string[]) {
  const names = new Map<string, string>();
  if (userIds.length === 0) return names;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.from("users").select("id, full_name").in("id", userIds);
  if (error) {
    logger.error("Faculty name lookup failed", { code: error.code });
    return names;
  }
  for (const row of data ?? []) {
    names.set(row.id as string, String(row.full_name ?? "Faculty"));
  }
  return names;
}

export async function getAcademicHouse(houseId: string): Promise<AcademicHouseRecord> {
  const houses = await listAcademicHouses();
  const house = houses.find((item) => item.id === houseId);
  if (!house) denyCrossCampus("house");
  return house;
}

function parseHouseWrite(input: { name?: string; displayOrder?: number | string | null; code?: string }) {
  const name = input.name?.trim() ?? "";
  if (!name) {
    throw new AppError("VALIDATION_ERROR", "House name is required.", {
      fieldErrors: { name: "House name is required." },
    });
  }
  const orderRaw = input.displayOrder;
  const displayOrder =
    orderRaw == null || orderRaw === ""
      ? 0
      : Number(orderRaw);
  if (!Number.isInteger(displayOrder)) {
    throw new AppError("VALIDATION_ERROR", "Display order must be a whole number.", {
      fieldErrors: { displayOrder: "Display order must be a whole number." },
    });
  }
  return { name, displayOrder };
}

export async function createAcademicHouse(input: {
  code: string;
  name: string;
  displayOrder?: number | string | null;
  clientCampusId?: string | null;
}) {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9_]+$/.test(code)) {
    throw new AppError("VALIDATION_ERROR", "House code must use letters, numbers, and underscores.", {
      fieldErrors: { code: "Use letters, numbers, and underscores." },
    });
  }
  const parsed = parseHouseWrite(input);
  const { campus } = await requireManager(input.clientCampusId);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_academic_house", {
    p_campus_id: campus.id,
    p_code: code,
    p_name: parsed.name,
    p_display_order: parsed.displayOrder,
  });
  if (error) throwDb(error, "create_academic_house failed");
  return { id: data as string };
}

export async function updateAcademicHouse(input: {
  houseId: string;
  name: string;
  displayOrder?: number | string | null;
  status: "ACTIVE" | "INACTIVE";
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  const parsed = parseHouseWrite(input);
  const { campus } = await requireManager(input.clientCampusId);
  await loadHouseRow(input.houseId, campus.id);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("update_academic_house", {
    p_house_id: input.houseId,
    p_campus_id: campus.id,
    p_name: parsed.name,
    p_display_order: parsed.displayOrder,
    p_status: input.status,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throwDb(error, "update_academic_house failed");
}

/** Deactivate or activate. Houses are never deleted. */
export async function setAcademicHouseStatus(input: {
  houseId: string;
  status: "ACTIVE" | "INACTIVE";
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  const { campus } = await requireManager(input.clientCampusId);
  const house = await loadHouseRow(input.houseId, campus.id);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("update_academic_house", {
    p_house_id: input.houseId,
    p_campus_id: campus.id,
    p_name: house.name as string,
    p_display_order: Number(house.display_order ?? 0),
    p_status: input.status,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throwDb(error, "update_academic_house status failed");
}

export async function assignAcademicHouseMentor(input: {
  houseId: string;
  facultyUserId: string;
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  if (!input.facultyUserId) {
    throw new AppError("VALIDATION_ERROR", "Choose an Academics faculty member on this campus.", {
      fieldErrors: { facultyUserId: "Choose a faculty member." },
    });
  }
  const { campus } = await requireManager(input.clientCampusId);
  const house = await loadHouseRow(input.houseId, campus.id);
  if (house.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Activate the house before assigning a mentor.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("assign_academic_house_mentor", {
    p_house_id: input.houseId,
    p_faculty_user_id: input.facultyUserId,
    p_campus_id: campus.id,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throwDb(error, "assign_academic_house_mentor failed");
  const assignmentId = data as string;
  const { data: assigned } = await supabase
    .from("academic_house_mentor_assignments")
    .select("scope_id")
    .eq("id", assignmentId)
    .maybeSingle();
  await ensureVerifiedTestScopeMemberships({
    scopeIds: [assigned?.scope_id ?? (house as { scope_id?: string | null }).scope_id ?? null],
    userIds: [input.facultyUserId],
  });
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "MENTOR_ASSIGNED",
      sourceEntityId: assignmentId,
    });
  } catch {
    // Notification failures must not roll back mentor assignment.
  }
  return { id: assignmentId };
}

/** Independently end an active house mentor assignment without affecting faculty profile or other assignments. */
export async function closeAcademicHouseMentor(input: {
  assignmentId: string;
  effectiveTo?: string | null;
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  if (!input.assignmentId?.trim()) {
    throw new AppError("VALIDATION_ERROR", "Select a mentor assignment to close.");
  }
  const { campus } = await requireManager(input.clientCampusId);
  const supabase = await createAuthenticatedServerClient();
  const effectiveToIso = closeEffectiveToIso(input.effectiveTo);
  const { data, error } = await supabase.rpc("close_academic_house_mentor", {
    p_assignment_id: input.assignmentId.trim(),
    p_campus_id: campus.id,
    p_effective_to: effectiveToIso,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throwDb(error, "close_academic_house_mentor failed");
  return data as { ok: boolean; id: string; status: "CLOSED"; effective_to: string };
}

export async function listCampusAcademicsFaculty(): Promise<CampusFacultyOption[]> {
  const { session, campus } = await requireReader();
  const supabase = await createAuthenticatedServerClient();
  const { data: accessRows, error } = await supabase
    .from("user_campus_access")
    .select("user_id")
    .eq("campus_id", campus.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .limit(500);
  if (error) {
    logger.error("Campus faculty access lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Faculty could not be loaded.");
  }
  const userIds = [...new Set((accessRows ?? []).map((row) => row.user_id as string))];
  if (userIds.length === 0) return [];

  const [profiles, roles, modules, users] = await Promise.all([
    supabase
      .from("faculty_profiles")
      .select("user_id, full_name, employee_id, status")
      .eq("institution_id", session.user.institution_id)
      .eq("status", "ACTIVE")
      .in("user_id", userIds),
    supabase.from("user_roles").select("user_id, roles!inner(code)").eq("status", "ACTIVE").in("user_id", userIds),
    supabase
      .from("user_module_access")
      .select("user_id")
      .eq("institution_id", session.user.institution_id)
      .eq("module", "ACADEMICS")
      .eq("status", "ACTIVE")
      .in("user_id", userIds),
    supabase.from("users").select("id, full_name, status").eq("status", "ACTIVE").in("id", userIds),
  ]);
  if (profiles.error || roles.error || modules.error || users.error) {
    logger.error("Campus faculty lookup failed");
    throw new AppError("INTERNAL_ERROR", "Faculty could not be loaded.");
  }

  const profileByUser = new Map(
    (profiles.data ?? []).map((row) => [row.user_id as string, row]),
  );
  const roleUsers = new Set<string>();
  for (const row of roles.data ?? []) {
    const code = (row.roles as { code?: string } | { code?: string }[] | null);
    const codes = Array.isArray(code) ? code : code ? [code] : [];
    if (codes.some((item) => item.code === "FACULTY" || item.code === "FACULTY_COORDINATOR")) {
      roleUsers.add(row.user_id as string);
    }
  }
  const moduleUsers = new Set((modules.data ?? []).map((row) => row.user_id as string));
  const userById = new Map((users.data ?? []).map((row) => [row.id as string, row]));

  return userIds
    .filter((userId) => {
      const user = userById.get(userId);
      if (!user) return false;
      const hasProfile = profileByUser.has(userId);
      const hasRole = roleUsers.has(userId);
      const hasModule = moduleUsers.has(userId);
      return (hasProfile || hasRole) && (hasRole || hasModule);
    })
    .map((userId) => {
      const profile = profileByUser.get(userId);
      const user = userById.get(userId);
      return {
        userId,
        fullName: String(profile?.full_name ?? user?.full_name ?? "Faculty"),
        employeeId: profile?.employee_id ? String(profile.employee_id) : null,
      };
    })
    .sort((left, right) => left.fullName.localeCompare(right.fullName));
}

export async function getSectionClassTeacherDetail(
  sectionId: string,
): Promise<SectionClassTeacherDetail> {
  const { campus } = await requireReader();
  const section = await loadSectionRow(sectionId, campus.id);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("section_class_teacher_assignments")
    .select("id, faculty_user_id, effective_from, effective_to, status")
    .eq("section_id", sectionId)
    .order("effective_from", { ascending: false })
    .limit(100);
  if (error) {
    logger.error("Class teacher history failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Class teacher could not be loaded.");
  }
  const names = await loadUserNames([
    ...new Set((data ?? []).map((row) => row.faculty_user_id as string)),
  ]);
  const rows: ClassTeacherSnapshot[] = (data ?? []).map((row) => ({
    assignmentId: row.id as string,
    facultyUserId: row.faculty_user_id as string,
    facultyName: names.get(row.faculty_user_id as string) ?? "Faculty",
    effectiveFrom: row.effective_from as string,
    effectiveTo: (row.effective_to as string | null) ?? null,
    status: row.status === "CLOSED" ? "CLOSED" : "ACTIVE",
  }));
  const students = await listStudentsInSection(sectionId);
  return {
    sectionId,
    sectionName: String(section.name ?? "Section"),
    campusId: campus.id,
    current: rows.find((row) => row.status === "ACTIVE") ?? null,
    history: rows.filter((row) => row.status === "CLOSED"),
    students,
  };
}

export async function assignSectionClassTeacher(input: {
  sectionId: string;
  facultyUserId: string;
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  if (!input.facultyUserId) {
    throw new AppError("VALIDATION_ERROR", "Choose an Academics faculty member on this campus.", {
      fieldErrors: { facultyUserId: "Choose a faculty member." },
    });
  }
  const { campus } = await requireManager(input.clientCampusId);
  await loadSectionRow(input.sectionId, campus.id);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("assign_section_class_teacher", {
    p_section_id: input.sectionId,
    p_faculty_user_id: input.facultyUserId,
    p_campus_id: campus.id,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throwDb(error, "assign_section_class_teacher failed");
  const assignmentId = data as string;
  const { data: assigned } = await supabase
    .from("section_class_teacher_assignments")
    .select("scope_id")
    .eq("id", assignmentId)
    .maybeSingle();
  await ensureVerifiedTestScopeMemberships({
    scopeIds: [assigned?.scope_id ?? null],
    userIds: [input.facultyUserId],
  });
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "CLASS_TEACHER_ASSIGNED",
      sourceEntityId: assignmentId,
    });
  } catch {
    // Notification failures must not roll back class-teacher assignment.
  }
  return { id: assignmentId };
}

/** Independently close an active class teacher assignment without affecting faculty profile or other assignments. */
export async function closeSectionClassTeacher(input: {
  assignmentId: string;
  effectiveTo?: string | null;
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  if (!input.assignmentId?.trim()) {
    throw new AppError("VALIDATION_ERROR", "Select a class teacher assignment to close.");
  }
  const { campus } = await requireManager(input.clientCampusId);
  const supabase = await createAuthenticatedServerClient();
  const effectiveToIso = closeEffectiveToIso(input.effectiveTo);
  const { data, error } = await supabase.rpc("close_section_class_teacher", {
    p_assignment_id: input.assignmentId.trim(),
    p_campus_id: campus.id,
    p_effective_to: effectiveToIso,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throwDb(error, "close_section_class_teacher failed");
  return data as { ok: boolean; id: string; status: "CLOSED"; effective_to: string };
}

export async function assignStudentAcademicHouse(input: {
  studentProfileId: string;
  houseId: string;
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  if (!input.studentProfileId?.trim()) {
    throw new AppError("VALIDATION_ERROR", "Choose a student.", {
      fieldErrors: { studentProfileId: "Choose a student." },
    });
  }
  if (!input.houseId?.trim()) {
    throw new AppError("VALIDATION_ERROR", "Choose a house.", {
      fieldErrors: { houseId: "Choose a house." },
    });
  }
  const { campus } = await requireManager(input.clientCampusId);
  const house = await loadHouseRow(input.houseId, campus.id);
  if (house.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Activate the house before allocating students.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("assign_student_academic_house", {
    p_student_profile_id: input.studentProfileId,
    p_house_id: input.houseId,
    p_campus_id: campus.id,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throwDb(error, "assign_student_academic_house failed");
  const assignmentId = data as string;
  const [{ data: assigned }, { data: mentor }] = await Promise.all([
    supabase
      .from("student_house_assignments")
      .select("scope_id")
      .eq("id", assignmentId)
      .maybeSingle(),
    supabase
      .from("academic_house_mentor_assignments")
      .select("faculty_user_id, scope_id")
      .eq("house_id", input.houseId)
      .eq("status", "ACTIVE")
      .maybeSingle(),
  ]);
  await ensureVerifiedTestScopeMemberships({
    scopeIds: [assigned?.scope_id ?? mentor?.scope_id ?? null],
    userIds: [mentor?.faculty_user_id ?? null],
  });
  return { id: assignmentId };
}

export async function listStudentsInAcademicHouse(
  houseId: string,
): Promise<AcademicHouseStudentRow[]> {
  const { session, campus } = await requireReader();
  await loadHouseRow(houseId, campus.id);
  const supabase = await createAuthenticatedServerClient();
  // Flat house rows + separate profile resolve (avoid nested !inner 57014 under load).
  const { data, error } = await supabase
    .from("student_house_assignments")
    .select("id, student_profile_id, effective_from")
    .eq("house_id", houseId)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("effective_from", { ascending: false })
    .limit(500);
  if (error) {
    logger.error("House student roster failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "House students could not be loaded.");
  }
  const assignRows = data ?? [];
  if (assignRows.length === 0) return [];

  const profileIds = [
    ...new Set(assignRows.map((row) => String(row.student_profile_id)).filter(Boolean)),
  ];
  const { data: profiles, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, register_number, full_name, status, official_email, current_campus_id")
    .in("id", profileIds)
    .limit(500);
  if (profileError) {
    logger.error("House student profile resolve failed", { code: profileError.code });
    throw new AppError("INTERNAL_ERROR", "House students could not be loaded.");
  }
  const profileById = new Map(
    (profiles ?? []).map((row) => [String(row.id), row] as const),
  );

  return assignRows
    .map((row) => {
      const profile = profileById.get(String(row.student_profile_id));
      if (!profile) return null;
      if (
        profile.current_campus_id &&
        String(profile.current_campus_id) !== campus.id
      ) {
        return null;
      }
      return {
        assignmentId: String(row.id),
        studentProfileId: String(profile.id),
        registerNumber: String(profile.register_number ?? "—"),
        fullName: String(profile.full_name ?? "—"),
        status: String(profile.status ?? "ACTIVE"),
        officialEmail: profile.official_email ? String(profile.official_email) : null,
        effectiveFrom: row.effective_from ? String(row.effective_from) : null,
      } satisfies AcademicHouseStudentRow;
    })
    .filter((row): row is AcademicHouseStudentRow => Boolean(row))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export async function listStudentsInSection(
  sectionId: string,
): Promise<AcademicHouseStudentRow[]> {
  const { session, campus } = await requireReader();
  await loadSectionRow(sectionId, campus.id);
  const supabase = await createAuthenticatedServerClient();
  // Flat enrolments first — nested profile embeds have timed out (57014) under
  // concurrent Academics desk load; resolve profiles in a second bounded query.
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select("id, student_profile_id, created_at")
    .eq("section_id", sectionId)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    logger.error("Section student roster failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Section students could not be loaded.");
  }
  const enrolRows = data ?? [];
  if (enrolRows.length === 0) return [];

  const profileIds = [
    ...new Set(enrolRows.map((row) => String(row.student_profile_id)).filter(Boolean)),
  ];
  const { data: profiles, error: profileError } = await supabase
    .from("student_profiles")
    .select("id, register_number, full_name, status, official_email, current_campus_id")
    .in("id", profileIds)
    .limit(500);
  if (profileError) {
    logger.error("Section student profile resolve failed", { code: profileError.code });
    throw new AppError("INTERNAL_ERROR", "Section students could not be loaded.");
  }
  const profileById = new Map(
    (profiles ?? []).map((row) => [String(row.id), row] as const),
  );

  return enrolRows
    .map((row) => {
      const profile = profileById.get(String(row.student_profile_id));
      if (!profile) return null;
      if (
        profile.current_campus_id &&
        String(profile.current_campus_id) !== campus.id
      ) {
        return null;
      }
      return {
        assignmentId: String(row.id),
        studentProfileId: String(profile.id),
        registerNumber: String(profile.register_number ?? "—"),
        fullName: String(profile.full_name ?? "—"),
        status: String(profile.status ?? "ACTIVE"),
        officialEmail: profile.official_email ? String(profile.official_email) : null,
        effectiveFrom: row.created_at ? String(row.created_at) : null,
      } satisfies AcademicHouseStudentRow;
    })
    .filter((row): row is AcademicHouseStudentRow => Boolean(row))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/** Campus ACTIVE students for house allocation pickers (Admin). */
export async function listCampusStudentsForHouseAssign(
  search?: string,
): Promise<HouseAssignableStudentOption[]> {
  const { session, campus } = await requireReader();
  const supabase = await createAuthenticatedServerClient();
  let request = supabase
    .from("student_profiles")
    .select("id, register_number, full_name, current_campus_id")
    .eq("institution_id", session.user.institution_id)
    .eq("current_campus_id", campus.id)
    .eq("status", "ACTIVE")
    .order("full_name")
    .limit(300);
  const term = search?.trim() ?? "";
  if (term) {
    const filters = postgrestIlikeOr(["full_name", "register_number"], term);
    if (filters) request = request.or(filters);
  }
  const { data, error } = await request;
  if (error) {
    logger.error("House assign student options failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Students could not be loaded.");
  }
  const studentIds = (data ?? []).map((row) => String(row.id));
  const houseByStudent = new Map<string, { id: string; name: string }>();
  if (studentIds.length > 0) {
    const { data: houses } = await supabase
      .from("student_house_assignments")
      .select("student_profile_id, academic_houses!inner(id, name, status)")
      .eq("institution_id", session.user.institution_id)
      .eq("status", "ACTIVE")
      .in("student_profile_id", studentIds)
      .limit(studentIds.length);
    for (const row of houses ?? []) {
      const house = Array.isArray(row.academic_houses)
        ? row.academic_houses[0]
        : row.academic_houses;
      if (!house) continue;
      houseByStudent.set(String(row.student_profile_id), {
        id: String(house.id),
        name: String(house.name ?? "House"),
      });
    }
  }
  return (data ?? []).map((row) => {
    const current = houseByStudent.get(String(row.id));
    return {
      studentProfileId: String(row.id),
      registerNumber: String(row.register_number ?? "—"),
      fullName: String(row.full_name ?? "—"),
      currentHouseId: current?.id ?? null,
      currentHouseName: current?.name ?? null,
    };
  });
}

export async function scopeSetupMasterOptions(
  options: MasterOptionsPayload,
): Promise<MasterOptionsPayload> {
  const { session, campus } = await requireReader();
  const supabase = await createAuthenticatedServerClient();
  const [batches, sections] = await Promise.all([
    supabase
      .from("batches")
      .select("id")
      .eq("institution_id", session.user.institution_id)
      .eq("campus_id", campus.id)
      .is("deleted_at", null)
      .limit(500),
    supabase
      .from("sections")
      .select("id")
      .eq("institution_id", session.user.institution_id)
      .eq("campus_id", campus.id)
      .is("deleted_at", null)
      .limit(500),
  ]);
  if (batches.error || sections.error) {
    logger.error("Campus master option scope failed");
    throw new AppError("INTERNAL_ERROR", "Campus academic setup could not be loaded.");
  }
  const batchIds = new Set((batches.data ?? []).map((row) => row.id as string));
  const sectionIds = new Set((sections.data ?? []).map((row) => row.id as string));
  const hidden = await loadCampusHiddenAcademicSetupIds(campus.id);
  return {
    ...options,
    programmes: excludeHiddenIds(options.programmes, hidden.PROGRAMME),
    academicYears: excludeHiddenIds(options.academicYears, hidden.ACADEMIC_YEAR),
    batches: options.batches.filter(
      (batch) => batchIds.has(batch.id) && !hidden.PROGRAMME.includes(batch.programmeId),
    ),
    semesters: excludeHiddenIds(options.semesters, hidden.SEMESTER).filter(
      (semester) => !hidden.PROGRAMME.includes(semester.programmeId),
    ),
    sections: options.sections.filter((section) => sectionIds.has(section.id)),
    specializations: excludeHiddenIds(options.specializations, hidden.SPECIALIZATION).filter(
      (specialization) => !hidden.PROGRAMME.includes(specialization.programmeId),
    ),
  };
}

export type CampusSectionsListTimings = {
  authMs: number;
  sectionsMs: number;
  teacherMs: number;
  enrolmentCountMs: number;
  teacherNamesMs: number;
  totalMs: number;
};

export async function listCampusSections(
  query: ListQuery,
  options?: { debugTiming?: boolean; expectedCampusId?: unknown; session?: SessionUser },
): Promise<{
  items: Record<string, string | number | null>[];
  total: number;
  teachers: Record<string, { facultyName: string; effectiveFrom: string }>;
  timings?: CampusSectionsListTimings;
}> {
  const wall0 = Date.now();
  const tAuth = Date.now();
  const { session, campus } = await requireReaderCampusId(options?.session);
  if (options?.expectedCampusId !== undefined && options?.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
  }
  const authMs = Date.now() - tAuth;
  const supabase = await createAuthenticatedServerClient();
  const from = listOffset(query);
  const to = from + query.pageSize - 1;
  // List UI needs identity + label columns only (not SELECT *).
  const SECTION_LIST_COLUMNS =
    "id, institution_id, campus_id, batch_id, semester_id, name, code, status, updated_at, created_at";
  const tSections = Date.now();
  let request = supabase
    .from("sections")
    .select(SECTION_LIST_COLUMNS, { count: "exact" })
    .eq("institution_id", session.user.institution_id)
    .eq("campus_id", campus.id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .range(from, to);
  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }
  if (query.search) {
    const filters = postgrestIlikeOr(["name", "code"], query.search);
    if (filters) request = request.or(filters);
  }
  const { data, error, count } = await request;
  const sectionsMs = Date.now() - tSections;
  if (error) {
    if (error.code === "PGRST103" || /range not satisfiable/i.test(error.message ?? "")) {
      let totalOut: number;
      if (typeof count === "number") {
        totalOut = count;
      } else {
        let recount = supabase
          .from("sections")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", session.user.institution_id)
          .eq("campus_id", campus.id)
          .is("deleted_at", null);
        if (query.status !== "ALL") recount = recount.eq("status", query.status);
        const { count: headCount } = await recount;
        totalOut = headCount ?? 0;
      }
      return {
        items: [],
        total: totalOut,
        teachers: {},
        ...(options?.debugTiming
          ? {
              timings: {
                authMs,
                sectionsMs,
                teacherMs: 0,
                enrolmentCountMs: 0,
                teacherNamesMs: 0,
                totalMs: Date.now() - wall0,
              },
            }
          : {}),
      };
    }
    logger.error("Campus section list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Sections could not be loaded.");
  }
  const items = ((data ?? []) as Record<string, string | number | null>[]).filter((row) =>
    visibleInNormalSetupList(row.campus_id == null ? null : String(row.campus_id), campus.id),
  );
  const sectionIds = items.map((row) => String(row.id));
  const teachers: Record<string, { facultyName: string; effectiveFrom: string }> = {};
  const studentCountBySection = new Map<string, number>();
  let teacherMs = 0;
  let enrolmentCountMs = 0;
  let teacherNamesMs = 0;
  if (sectionIds.length > 0) {
    const tSide = Date.now();
    const [teacherResult, enrolResult] = await Promise.all([
      supabase
        .from("section_class_teacher_assignments")
        .select(
          "section_id, faculty_user_id, effective_from, status, users!section_class_teacher_assignments_faculty_user_id_fkey(full_name)",
        )
        .eq("status", "ACTIVE")
        .in("section_id", sectionIds),
      // Page-local counts only. Semantics unchanged: ACTIVE enrolments for listed section ids.
      // Limit retained as a safety cap; page size is typically ≤25 sections.
      supabase
        .from("student_academic_enrolments")
        .select("section_id")
        .eq("institution_id", session.user.institution_id)
        .eq("status", "ACTIVE")
        .in("section_id", sectionIds)
        .limit(5000),
    ]);
    const sideMs = Date.now() - tSide;
    teacherMs = sideMs;
    enrolmentCountMs = sideMs;
    if (teacherResult.error) {
      logger.error("Section class teacher list failed", { code: teacherResult.error.code });
      throw new AppError("INTERNAL_ERROR", "Class teachers could not be loaded.");
    }
    if (!enrolResult.error) {
      for (const row of enrolResult.data ?? []) {
        const sectionId = String(row.section_id ?? "");
        if (!sectionId) continue;
        studentCountBySection.set(sectionId, (studentCountBySection.get(sectionId) ?? 0) + 1);
      }
    }
    const teacherRows = (teacherResult.data ?? []) as Array<{
      section_id: string;
      faculty_user_id: string;
      effective_from: string;
      users?: { full_name?: string | null } | Array<{ full_name?: string | null }> | null;
    }>;
    const tNames = Date.now();
    const missingNameUserIds = [
      ...new Set(
        teacherRows
          .filter((row) => {
            const rel = Array.isArray(row.users) ? row.users[0] : row.users;
            return !rel?.full_name;
          })
          .map((row) => row.faculty_user_id)
          .filter(Boolean),
      ),
    ];
    const fallbackNames =
      missingNameUserIds.length > 0 ? await loadUserNames(missingNameUserIds) : new Map<string, string>();
    teacherNamesMs = Date.now() - tNames;
    for (const row of teacherRows) {
      const rel = Array.isArray(row.users) ? row.users[0] : row.users;
      const resolvedName = rel?.full_name || fallbackNames.get(row.faculty_user_id) || "Faculty";
      teachers[row.section_id] = {
        facultyName: resolvedName,
        effectiveFrom: row.effective_from,
      };
    }
  }
  const itemsWithCounts = items.map((row) => ({
    ...row,
    student_count: studentCountBySection.get(String(row.id)) ?? 0,
  }));
  return {
    items: itemsWithCounts,
    total: count ?? itemsWithCounts.length,
    teachers,
    ...(options?.debugTiming
      ? {
          timings: {
            authMs,
            sectionsMs,
            teacherMs,
            enrolmentCountMs,
            teacherNamesMs,
            totalMs: Date.now() - wall0,
          },
        }
      : {}),
  };
}
