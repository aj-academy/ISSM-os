import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { runBoundedPool, studentImportConcurrency } from "@/lib/imports/bounded-pool";
import { importConfirmMode } from "@/lib/imports/confirm-mode";
import { detectEmailTypo } from "@/lib/imports/email-typos";
import type { ImportProgress } from "@/lib/imports/import-rows";
import { canRetryImport, finalImportStatus } from "@/lib/imports/job-outcome";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicAdmin, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  createInitialEnrolment,
  createInitialEnrolmentsBatch,
} from "@/server/services/academic-mapping/enrolments";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { createFaculty } from "@/server/services/faculty-management/faculty";
import { invalidateCampusStudentCountCache } from "@/server/services/people/campus-scoped-counts";
import {
  createStudent,
  loadStudentCreationContext,
  type StudentCreationContext,
} from "@/server/services/student-management/students";
import type { ImportJob, PendingAcademicMapping } from "@/types/people";

type DbClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

type ImportRow = {
  id: string;
  normalized_payload: {
    identity?: Record<string, unknown>;
    pendingAcademicMapping?: PendingAcademicMapping | null;
    campusId?: string | null;
  };
};

/** The few row fields the campus and email checks need. */
type RowCheck = { email: string | null; campusId: string | null; sectionId: string | null };

type ExistingProfile = {
  id: string;
  register_number: string;
  official_email: string;
  current_campus_id: string | null;
  created_at: string;
};

/** One request stops starting new rows after this long; the client then asks for the next slice. */
const SLICE_BUDGET_MS = 8_000;
const JOB_LEASE_TTL_SECONDS = 180;
const MAX_ROW_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 750;
const DB_PAGE = 1000;

async function openJob(jobId: string) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data: job, error } = await supabase
    .from("import_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR", "The import could not be loaded.");
  if (!job) throw new AppError("NOT_FOUND", "Import was not found.");
  return { session, supabase, job: job as ImportJob };
}

function auditJob(
  session: SessionUser,
  jobId: string,
  action: string,
  after?: Record<string, unknown>,
) {
  return writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? "MODULE_ADMIN",
    action,
    entityType: "IMPORT_JOB",
    entityId: jobId,
    after,
  });
}

async function countRows(supabase: DbClient, jobId: string, status: string): Promise<number> {
  const { count, error } = await supabase
    .from("import_job_rows")
    .select("id", { count: "exact", head: true })
    .eq("job_id", jobId)
    .eq("status", status);
  if (error) {
    logger.error("Import row status count failed", { jobId, status, code: error.code });
    throw new AppError("INTERNAL_ERROR", "Import progress could not be verified.");
  }
  return count ?? 0;
}

async function loadCounts(supabase: DbClient, jobId: string) {
  const [imported, skipped, failed, remaining] = await Promise.all([
    countRows(supabase, jobId, "IMPORTED"),
    countRows(supabase, jobId, "SKIPPED_DUPLICATE"),
    countRows(supabase, jobId, "FAILED"),
    countRows(supabase, jobId, "VALID"),
  ]);
  return { imported, skipped, failed, remaining };
}

function toProgress(
  job: ImportJob,
  status: string,
  counts: Awaited<ReturnType<typeof loadCounts>>,
): ImportProgress {
  const processed = counts.imported + counts.skipped + counts.failed;
  return {
    jobId: job.id,
    status,
    total: processed + counts.remaining,
    processed,
    ...counts,
  };
}

async function updateJob(
  supabase: DbClient,
  session: SessionUser,
  jobId: string,
  patch: Record<string, unknown>,
) {
  const { data, error } = await supabase
    .from("import_jobs")
    .update(patch)
    .eq("id", jobId)
    .eq("institution_id", session.user.institution_id)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    logger.error("Import job update failed", { jobId, code: error?.code ?? "NO_ROW" });
    throw new AppError("INTERNAL_ERROR", "The import status could not be saved.");
  }
}

/** Reads every row in these states, beyond PostgREST's 1,000-row response cap. */
async function loadRowChecks(supabase: DbClient, jobId: string, statuses: string[]) {
  const rows: RowCheck[] = [];
  for (let from = 0; ; from += DB_PAGE) {
    const { data, error } = await supabase
      .from("import_job_rows")
      .select(
        "email:normalized_payload->identity->>officialEmail, campusId:normalized_payload->>campusId, sectionId:normalized_payload->pendingAcademicMapping->>sectionId",
      )
      .eq("job_id", jobId)
      .in("status", statuses)
      .order("row_number")
      .range(from, from + DB_PAGE - 1);
    if (error) throw new AppError("INTERNAL_ERROR", "Import rows could not be loaded.");
    rows.push(...((data ?? []) as unknown as RowCheck[]));
    if ((data ?? []).length < DB_PAGE) return rows;
  }
}

/**
 * A dual-campus administrator can switch campus between preview and confirm. Students are
 * stamped with the selected campus, so stop unless it is the campus this file was checked for.
 */
async function assertRowsMatchCampus(
  supabase: DbClient,
  rows: RowCheck[],
  actorCampusId: string,
  verifiedSectionIds: Set<string> = new Set(),
) {
  const campusIds = new Set(rows.map((row) => row.campusId).filter((id): id is string => Boolean(id)));
  const sectionIds = [
    ...new Set(
      rows
        .map((row) => row.sectionId)
        .filter((id): id is string => Boolean(id) && !verifiedSectionIds.has(id as string)),
    ),
  ];
  if (sectionIds.length > 0) {
    const { data, error } = await supabase
      .from("sections")
      .select("id, campus_id")
      .in("id", sectionIds);
    if (error) throw new AppError("INTERNAL_ERROR", "The import campus could not be verified.");
    if ((data ?? []).length !== sectionIds.length) {
      throw new AppError(
        "VALIDATION_ERROR",
        "A class section in this file is no longer available. Check Academic Setup, then upload the file again.",
      );
    }
    for (const section of data ?? []) if (section.campus_id) campusIds.add(String(section.campus_id));
  }
  if ([...campusIds].some((id) => id !== actorCampusId)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This file was prepared for a different campus. Switch to that campus, then continue the import.",
    );
  }
  for (const id of sectionIds) verifiedSectionIds.add(id);
}

function assertEmailsReviewed(rows: RowCheck[], acknowledged: boolean | undefined) {
  if (acknowledged) return;
  const flagged = rows.filter((row) => detectEmailTypo(row.email ?? "")).length;
  if (flagged === 0) return;
  throw new AppError(
    "VALIDATION_ERROR",
    `${flagged} email address${flagged === 1 ? " looks" : "es look"} mistyped. Review and acknowledge the flagged rows before importing. An email cannot be changed after the student is imported.`,
  );
}

/** Accepts the job and returns at once. No accounts are created in this request. */
export async function confirmImportJob(
  jobId: string,
  options: { acknowledgeEmailWarnings?: boolean } = {},
): Promise<ImportProgress> {
  const { session, supabase, job } = await openJob(jobId);
  const mode = importConfirmMode(job.status);
  if (mode === "REJECT") {
    throw new AppError("CONFLICT", "This import cannot be confirmed in its current state.");
  }
  const counts = await loadCounts(supabase, jobId);
  if (mode === "NOOP" || counts.remaining === 0) return toProgress(job, job.status, counts);

  if (job.type === "STUDENT") {
    const [rows, actorCampusId] = await Promise.all([
      loadRowChecks(supabase, jobId, ["VALID"]),
      resolveActorCampusIdForSession(session),
    ]);
    await assertRowsMatchCampus(supabase, rows, actorCampusId);
    assertEmailsReviewed(rows, options.acknowledgeEmailWarnings);
  }

  if (job.status !== "IMPORTING") {
    await updateJob(supabase, session, jobId, { status: "IMPORTING" });
    await auditJob(session, jobId, "IMPORT_CONFIRMED", { rows: counts.remaining });
  }
  return toProgress(job, "IMPORTING", counts);
}

/** Puts skipped and failed rows back in the queue. Imported rows are never touched. */
export async function retryImportJob(
  jobId: string,
  options: { acknowledgeEmailWarnings?: boolean } = {},
): Promise<ImportProgress> {
  const { session, supabase, job } = await openJob(jobId);
  if (!canRetryImport(job)) {
    throw new AppError("CONFLICT", "This import has no skipped or failed rows to retry.");
  }
  if (job.type === "STUDENT") {
    const [rows, actorCampusId] = await Promise.all([
      loadRowChecks(supabase, jobId, ["SKIPPED_DUPLICATE", "FAILED"]),
      resolveActorCampusIdForSession(session),
    ]);
    await assertRowsMatchCampus(supabase, rows, actorCampusId);
    assertEmailsReviewed(rows, options.acknowledgeEmailWarnings);
  }
  const { data: requeued, error } = await supabase
    .from("import_job_rows")
    .update({ status: "VALID", errors: [] })
    .eq("job_id", jobId)
    .in("status", ["SKIPPED_DUPLICATE", "FAILED"])
    .select("id");
  if (error) {
    logger.error("Import retry requeue failed", { jobId, code: error.code });
    throw new AppError("INTERNAL_ERROR", "The rows could not be queued for retry.");
  }
  const counts = await loadCounts(supabase, jobId);
  await updateJob(supabase, session, jobId, {
    status: "IMPORTING",
    imported_rows: counts.imported,
    skipped_rows: counts.skipped,
    failed_rows: counts.failed,
  });
  await auditJob(session, jobId, "IMPORT_RETRY_REQUESTED", {
    requeued: (requeued ?? []).length,
    previous: { imported: job.imported_rows, skipped: job.skipped_rows, failed: job.failed_rows },
  });
  return toProgress(job, "IMPORTING", counts);
}

/**
 * Cross-instance job lock on the existing lease table, in its own key namespace.
 * It expires by itself if a server instance dies.
 */
async function withJobLease<T>(
  institutionId: string,
  jobId: string,
  work: () => Promise<T>,
): Promise<T | null> {
  const service = createServiceRoleClient({ requestTimeoutMs: 10_000 });
  const key = `import-job:${jobId.toLowerCase()}`;
  const { data, error } = await service.rpc("claim_student_auth_invite_lease", {
    p_institution_id: institutionId,
    p_normalized_email: key,
    p_lease_ttl_seconds: JOB_LEASE_TTL_SECONDS,
  });
  if (error) throw new AppError("INTERNAL_ERROR", "The import lock is unavailable. Try again shortly.");
  const claim = Array.isArray(data) ? data[0] : data;
  if (claim?.outcome !== "CLAIMED" || !claim.lease_token) return null;
  try {
    return await work();
  } finally {
    try {
      // FAILED with no cooldown releases the key immediately; it does not describe the import.
      const { error: releaseError } = await service.rpc("finalize_student_auth_invite_lease", {
        p_institution_id: institutionId,
        p_normalized_email: key,
        p_lease_token: claim.lease_token,
        p_outcome: "FAILED",
        p_cooldown_seconds: 0,
      });
      if (releaseError) logger.error("Import lock release failed", { code: releaseError.code });
    } catch {
      logger.error("Import lock release failed", { code: "LEASE_RELEASE_FAILED" });
    }
  }
}

/** Retries server-side faults with exponential backoff and jitter. Conflicts are never retried. */
async function withTransientRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      const transient =
        !(error instanceof AppError) ||
        (error.code === "INTERNAL_ERROR" && error.fieldErrors?.failureCode !== "AUTH_CREATE_FAILED");
      if (!transient || attempt >= MAX_ROW_ATTEMPTS) throw error;
      const delay = RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay + Math.random() * delay));
    }
  }
}

async function loadExistingProfiles(institutionId: string, rows: ImportRow[]) {
  const emails = rows
    .map((row) => String(row.normalized_payload.identity?.officialEmail ?? "").trim().toLowerCase())
    .filter(Boolean);
  const byEmail = new Map<string, ExistingProfile>();
  if (emails.length === 0) return byEmail;
  const { data, error } = await createServiceRoleClient({ requestTimeoutMs: 10_000 })
    .from("student_profiles")
    .select("id, register_number, official_email, current_campus_id, created_at")
    .eq("institution_id", institutionId)
    .in("official_email", emails);
  if (error) throw new AppError("INTERNAL_ERROR", "Existing students could not be verified.");
  for (const row of (data ?? []) as ExistingProfile[]) byEmail.set(row.official_email.toLowerCase(), row);
  return byEmail;
}

type StudentBatch = {
  job: ImportJob;
  context: StudentCreationContext;
  existing: Map<string, ExistingProfile>;
  supabase: DbClient;
};

/** Civil date key (YYYY-MM-DD). A UTC date would be yesterday until 05:30 in India. */
function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** Creates the student, or picks up the one an interrupted attempt at this row created. */
async function importStudentIdentity(row: ImportRow, batch: StudentBatch): Promise<string> {
  const identity = row.normalized_payload.identity ?? {};
  const known = batch.existing.get(String(identity.officialEmail ?? "").trim().toLowerCase());
  // Same person, same campus, created after this file was uploaded: an earlier attempt at this
  // row was interrupted after the profile was saved. Finish it instead of reporting a duplicate.
  if (
    known &&
    known.register_number.trim().toLowerCase() ===
      String(identity.registerNumber ?? "").trim().toLowerCase() &&
    known.current_campus_id === batch.context.actorCampusId &&
    Date.parse(known.created_at) >= Date.parse(batch.job.created_at)
  ) {
    return known.id;
  }
  // Bulk import creates the student profile/identity WITHOUT auto-sending invite emails.
  const created = await withTransientRetry(() =>
    createStudent(identity, undefined, { skipInviteEmail: true, context: batch.context }),
  );
  return created.id;
}

type Placement = { row: ImportRow; profileId: string; mapping: PendingAcademicMapping };

function placementInput({ profileId, mapping }: Placement) {
  return {
    studentProfileId: profileId,
    programmeId: mapping.programmeId,
    batchId: mapping.batchId,
    semesterId: mapping.semesterId,
    sectionId: mapping.sectionId,
    specializationId: mapping.specializationId ?? null,
    effectiveFrom: todayInIndia(),
    changeReason: "Student bulk import",
  };
}

/**
 * Places a chunk of students with one insert. Only when that is rejected are they placed one
 * by one, to find out which row is at fault. Returns the rows that could not be placed.
 */
async function placeStudents(placements: Placement[], batch: StudentBatch) {
  const failures = new Map<string, unknown>();
  // Also covers a retry after an insert succeeded but its response was lost.
  const loadPending = async (candidates: Placement[]) => {
    const { data, error } = await batch.supabase
      .from("student_academic_enrolments")
      .select("student_profile_id, section_id")
      .eq("status", "ACTIVE")
      .in("student_profile_id", candidates.map((item) => item.profileId));
    if (error) throw new AppError("INTERNAL_ERROR");
    const sections = new Map((data ?? []).map((item) => [item.student_profile_id, item.section_id]));
    return candidates.filter((item) => sections.get(item.profileId) !== item.mapping.sectionId);
  };
  if (placements.length === 0) return failures;
  try {
    await withTransientRetry(async () => {
      const pending = await loadPending(placements);
      await createInitialEnrolmentsBatch(batch.context.session, pending.map(placementInput));
    });
  } catch (batchError) {
    if (!(batchError instanceof AppError) || batchError.code === "INTERNAL_ERROR") {
      for (const item of placements) failures.set(item.row.id, batchError);
      return failures;
    }
    for (const item of placements) {
      try {
        await withTransientRetry(async () => {
          const [pending] = await loadPending([item]);
          if (pending) await createInitialEnrolment(placementInput(pending));
        });
      } catch (rowError) {
        failures.set(item.row.id, rowError);
      }
    }
  }
  return failures;
}

function describePlacementFailure(error: unknown) {
  const reason =
    error instanceof AppError && error.code !== "INTERNAL_ERROR"
      ? error.safeMessage
      : "The placement could not be saved.";
  return `The student was created but the class placement was not. ${reason} Retry to finish this row.`;
}
type RowResult = { status: "IMPORTED" | "SKIPPED_DUPLICATE" | "FAILED"; message: string | null };
const IMPORTED: RowResult = { status: "IMPORTED", message: null };

/** Saves and clears finished rows. Rows with the same result share one update. */
async function saveRowResults(supabase: DbClient, results: Map<string, RowResult>) {
  const groups = new Map<string, { result: RowResult; ids: string[] }>();
  for (const [id, result] of results) {
    const key = `${result.status}|${result.message ?? ""}`;
    const group = groups.get(key) ?? { result, ids: [] };
    group.ids.push(id);
    groups.set(key, group);
  }
  for (const { result, ids } of groups.values()) {
    const { error } = await supabase
      .from("import_job_rows")
      .update({ status: result.status, errors: result.message ? [result.message] : [] })
      .in("id", ids)
      .eq("status", "VALID");
    // Leaving rows VALID would loop forever, so stop; the next run resumes them safely.
    if (error) throw new AppError("INTERNAL_ERROR", "Import progress could not be saved.");
  }
  results.clear();
}

function describeRowFailure(error: unknown): RowResult {
  if (error instanceof AppError) {
    const inProgress = error.fieldErrors?.failureCode === "CREATION_IN_PROGRESS";
    const ownership = error.code === "CONFLICT" || error.code === "FORBIDDEN";
    if (ownership && !inProgress) return { status: "SKIPPED_DUPLICATE", message: error.safeMessage };
    if (error.code !== "INTERNAL_ERROR") return { status: "FAILED", message: error.safeMessage };
  }
  return { status: "FAILED", message: "A temporary server error stopped this row. Retry to import it." };
}

/**
 * Processes one short, bounded slice. Safe to call repeatedly and from several tabs:
 * the job lease admits one worker, each email has its own lease, and only VALID rows move.
 */
export async function processImportJob(
  jobId: string,
  options: { budgetMs?: number } = {},
): Promise<ImportProgress & { busy: boolean }> {
  const { session, supabase, job } = await openJob(jobId);
  if (job.status !== "IMPORTING") {
    return { ...toProgress(job, job.status, await loadCounts(supabase, jobId)), busy: false };
  }

  const result = await withJobLease(session.user.institution_id, jobId, async () => {
    const isStudent = job.type === "STUDENT";
    // Faculty creation sends invitation emails, so it stays strictly sequential.
    const concurrency = isStudent ? studentImportConcurrency() : 1;
    const context = isStudent ? await loadStudentCreationContext(undefined, session) : null;
    const verifiedSectionIds = new Set<string>();
    // Setup time is excluded, so a slow connection still makes progress in every slice.
    const deadline = Date.now() + (options.budgetMs ?? SLICE_BUDGET_MS);

    while (Date.now() < deadline) {
      const { data, error } = await supabase
        .from("import_job_rows")
        .select("id, normalized_payload")
        .eq("job_id", jobId)
        .eq("status", "VALID")
        .order("row_number")
        .limit(concurrency * 4);
      if (error) throw new AppError("INTERNAL_ERROR", "Import rows could not be loaded.");
      const rows = (data ?? []) as ImportRow[];
      if (rows.length === 0) break;

      let batch: StudentBatch | null = null;
      if (context) {
        const checks = rows.map(({ normalized_payload: payload }) => ({
          email: null,
          campusId: payload.campusId ?? null,
          sectionId: payload.pendingAcademicMapping?.sectionId ?? null,
        }));
        const [, existing] = await Promise.all([
          assertRowsMatchCampus(supabase, checks, context.actorCampusId, verifiedSectionIds),
          loadExistingProfiles(context.institutionId, rows),
        ]);
        batch = { job, context, existing, supabase };
      }

      const results = new Map<string, RowResult>();
      const placements: Placement[] = [];
      await runBoundedPool(
        rows,
        concurrency,
        async (row) => {
          try {
            if (!batch) {
              await createFaculty(row.normalized_payload.identity ?? {});
            } else {
              const profileId = await importStudentIdentity(row, batch);
              const mapping = row.normalized_payload.pendingAcademicMapping;
              if (mapping) placements.push({ row, profileId, mapping });
            }
            results.set(row.id, IMPORTED);
          } catch (rowError) {
            results.set(row.id, describeRowFailure(rowError));
            if (results.get(row.id)?.status === "FAILED") {
              logger.error("Import row failed", {
                jobId,
                rowId: row.id,
                code: rowError instanceof AppError ? rowError.code : "UNKNOWN",
              });
            }
          }
          // Each faculty row sends an invitation, so its result is saved before the next one starts.
          if (!batch) await saveRowResults(supabase, results);
        },
        () => Date.now() >= deadline,
      );
      if (batch) {
        for (const [rowId, placementError] of await placeStudents(placements, batch)) {
          results.set(rowId, { status: "FAILED", message: describePlacementFailure(placementError) });
          logger.error("Import placement failed", {
            jobId,
            rowId,
            code: placementError instanceof AppError ? placementError.code : "UNKNOWN",
          });
        }
        await saveRowResults(supabase, results);
      }
    }

    const counts = await loadCounts(supabase, jobId);
    const status =
      counts.remaining > 0
        ? "IMPORTING"
        : finalImportStatus(counts);
    await updateJob(supabase, session, jobId, {
      status,
      imported_rows: counts.imported,
      skipped_rows: counts.skipped,
      failed_rows: counts.failed,
    });
    if (isStudent) {
      invalidateCampusStudentCountCache({
        actorUserId: session.user.id,
        institutionId: session.user.institution_id,
      });
    }
    if (status !== "IMPORTING") {
      const action =
        status === "FAILED"
          ? "IMPORT_FAILED"
          : counts.skipped + counts.failed > 0
            ? "IMPORT_COMPLETED_WITH_ERRORS"
            : "IMPORT_COMPLETED";
      await auditJob(session, jobId, action, {
        imported: counts.imported,
        skipped: counts.skipped,
        failed: counts.failed,
      });
    }
    return toProgress(job, status, counts);
  });

  if (result) return { ...result, busy: false };
  return { ...toProgress(job, job.status, await loadCounts(supabase, jobId)), busy: true };
}
