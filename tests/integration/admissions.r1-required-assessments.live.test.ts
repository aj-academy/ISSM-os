import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type DbClient = {
  connect(): Promise<unknown>;
  end(): Promise<unknown>;
  query(queryText: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
};

/**
 * Database-backed R1 enforcement.
 *
 * Refuses the production project. Skips unless ISSM_R1_DEV_DATABASE_URL points
 * at an isolated admissions database that already has the repaired function
 * public.admission_required_assessments_satisfied. Every fixture is synthetic
 * and removed before the connection closes.
 */
const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const databaseFile = process.env.ISSM_R1_DEV_DATABASE_FILE ?? "";
const databaseUrl =
  process.env.ISSM_R1_DEV_DATABASE_URL ??
  (databaseFile && existsSync(databaseFile) ? readFileSync(databaseFile, "utf8").trim() : "");

if (databaseUrl.includes(PRODUCTION_REF)) {
  throw new Error("refused: ISSM_R1_DEV_DATABASE_URL points at production");
}

const configured = databaseUrl.startsWith("postgres") && !databaseUrl.includes(PRODUCTION_REF);

describe("R1 required-assessment database enforcement", () => {
  it("rejects a MET or single legacy pass while any required assessment is unmet", async (context) => {
    if (!configured) {
      context.skip();
      return;
    }
    const { default: pg } = await import("pg");
    const client = new pg.Client({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes("localhost") ? undefined : { rejectUnauthorized: false },
    });
    await client.connect();
    const suffix = randomUUID().slice(0, 8);
    try {
      const definition = await client.query(
        "select pg_get_functiondef('public.admission_required_assessments_satisfied(uuid, uuid)'::regprocedure) as def",
      );
      expect(definition.rows[0].def as string).toContain("requirement_level = 'REQUIRED'");
      expect(definition.rows[0].def as string).toContain("attempt.attempt_number desc");

      await client.query("begin");
      const fixture = await seed(client, suffix);
      await asUser(client, fixture.counsellorId);
      await expectSqlError(
        client,
        () =>
          client.query(
            `insert into public.admission_r1_decisions (
               institution_id, application_id, decision, basis, met_attempt_id
             ) values ($1, $2, 'COMPLETED', 'MET_PASS', $3)`,
            [fixture.institutionId, fixture.applicationId, fixture.metPassId],
          ),
        /ADMISSIONS_FORBIDDEN/,
      );

      await asUser(client, fixture.closerId);
      await expectSqlError(
        client,
        () =>
          client.query(
            `insert into public.admission_r1_decisions (
               institution_id, application_id, decision, basis, met_attempt_id
             ) values ($1, $2, 'COMPLETED', 'MET_PASS', $3)`,
            [fixture.institutionId, fixture.otherApplicationId, fixture.metPassId],
          ),
        /ADMISSIONS_VALIDATION/,
      );

      await expectReject(client, fixture, "MET_PASS", fixture.metPassId, null);
      await expectReject(client, fixture, "LEGACY_ASSESSMENT_PASS", null, fixture.legacyPassId);

      await client.query("reset role");
      await client.query(
        `update public.admission_assessment_attempts
         set result = 'FAIL', score = 10
         where id = $1`,
        [fixture.legacyPassId],
      );
      await asUser(client, fixture.closerId);
      await expectReject(client, fixture, "MET_PASS", fixture.metPassId, null);

      await client.query("reset role");
      await client.query(
        `update public.admission_assessment_attempts
         set attempt_status = 'SCHEDULED', result = 'PENDING', score = null,
             evaluated_at = null, evaluated_by = null
         where id = $1`,
        [fixture.legacyPassId],
      );
      await asUser(client, fixture.closerId);
      await expectReject(client, fixture, "MET_PASS", fixture.metPassId, null);

      await client.query("reset role");
      await client.query(
        `update public.admission_assessment_attempts
         set attempt_status = 'COMPLETED', result = 'PASS', score = 80,
             evaluated_by = $2, evaluated_at = now()
         where id = $1`,
        [fixture.legacyPassId, fixture.closerId],
      );
      await recordPass(client, fixture, fixture.missingAssessmentId);
      await asUser(client, fixture.closerId);
      const saved = await client.query(
        `insert into public.admission_r1_decisions (
           institution_id, application_id, decision, basis, met_attempt_id
         ) values ($1, $2, 'COMPLETED', 'MET_PASS', $3)
         returning evidence_result, evidence_score`,
        [fixture.institutionId, fixture.applicationId, fixture.metPassId],
      );
      expect(saved.rows[0].evidence_result).toBe("PASS");
      expect(Number(saved.rows[0].evidence_score)).toBe(18);

      await expectSqlError(
        client,
        () =>
          client.query(
            `insert into public.admission_r1_decisions (
               institution_id, application_id, decision, basis, met_attempt_id
             ) values ($1, $2, 'COMPLETED', 'MET_PASS', $3)`,
            [fixture.institutionId, fixture.applicationId, fixture.metPassId],
          ),
        /duplicate key|23505|already/,
      );

      await client.query("rollback");
    } finally {
      await client.query("rollback").catch(() => undefined);
      await client.end();
    }
  });
});

type Fixture = {
  closerId: string;
  counsellorId: string;
  metPassId: string;
  legacyPassId: string;
  missingAssessmentId: string;
  applicationId: string;
  otherApplicationId: string;
  institutionId: string;
  passes: Map<string, string>;
};

async function seed(client: DbClient, suffix: string): Promise<Fixture> {
  const institutionId = randomUUID();
  const closerId = randomUUID();
  const counsellorId = randomUUID();
  const applicantId = randomUUID();
  const otherApplicantId = randomUUID();
  const applicationId = randomUUID();
  const otherApplicationId = randomUUID();
  const cycleId = randomUUID();
  const intakeId = randomUUID();
  const programmeId = randomUUID();
  const offeringId = randomUUID();
  const definitionA = randomUUID();
  const definitionB = randomUUID();
  const mappingA = randomUUID();
  const mappingB = randomUUID();
  const metTestId = randomUUID();
  const metPassId = randomUUID();
  const legacyPassId = randomUUID();

  await client.query(
    `insert into public.institutions (id, name, short_name) values ($1, $2, $3)`,
    [institutionId, `R1 repair ${suffix}`, `R1${suffix}`],
  );
  for (const [id, email, name] of [
    [closerId, `r1-closer-${suffix}@example.test`, "R1 Closer"],
    [counsellorId, `r1-counsellor-${suffix}@example.test`, "R1 Counsellor"],
  ] as const) {
    await client.query(
      `insert into auth.users (
         instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
         raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
         confirmation_token, email_change, email_change_token_new, recovery_token,
         is_sso_user, is_anonymous
       ) values (
         '00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated',
         $2, '', now(), '{}'::jsonb, jsonb_build_object('full_name', $3::text), now(), now(),
         '', '', '', '', false, false
       )`,
      [id, email, name],
    );
    await client.query(
      `update public.users
          set institution_id = $2, email = $3, full_name = $4, status = 'ACTIVE'
        where id = $1`,
      [id, institutionId, email, name],
    );
    await client.query(
      `insert into public.user_module_access (institution_id, user_id, module, status)
       values ($1, $2, 'ADMISSIONS', 'ACTIVE')`,
      [institutionId, id],
    );
  }
  await client.query(
    `insert into public.admissions_staff_memberships (institution_id, user_id, role_code, status)
     values ($1, $2, 'ADMISSIONS_MANAGER', 'ACTIVE'), ($1, $3, 'COUNSELLOR', 'ACTIVE')`,
    [institutionId, closerId, counsellorId],
  );
  await client.query(
    `insert into public.admission_cycles (
       id, institution_id, code, name, academic_year_label, starts_on, ends_on, status
     ) values ($1, $2, $3, $3, '2026-27', '2026-01-01', '2026-12-31', 'ACTIVE')`,
    [cycleId, institutionId, `CY${suffix}`],
  );
  await client.query(
    `insert into public.admission_intakes (
       id, institution_id, admission_cycle_id, code, name, starts_on, ends_on, status
     ) values ($1, $2, $3, $4, $4, '2026-01-01', '2026-12-31', 'ACTIVE')`,
    [intakeId, institutionId, cycleId, `IN${suffix}`],
  );
  await client.query(
    `insert into public.programmes (id, institution_id, code, name)
     values ($1, $2, $3, $3)`,
    [programmeId, institutionId, `PG${suffix}`],
  );
  await client.query(
    `insert into public.admission_program_offerings (
       id, institution_id, admission_intake_id, programme_id,
       application_opens_at, application_closes_at, seat_capacity, status
     ) values (
       $1, $2, $3, $4, '2026-01-01T00:00:00Z', '2026-12-01T00:00:00Z', 10, 'OPEN'
     )`,
    [offeringId, institutionId, intakeId, programmeId],
  );
  for (const [id, name] of [
    [applicantId, "Synthetic"],
    [otherApplicantId, "Other"],
  ] as const) {
    await client.query(
      `insert into public.admission_applicants (
         id, institution_id, first_name, last_name, email, mobile
       ) values ($1, $2, $3, 'Applicant', $4, $5)`,
      [id, institutionId, name, `${name}-${suffix}@example.test`, `90000${suffix.slice(0, 5)}`],
    );
  }
  await client.query(
    `insert into public.admission_applications (
       id, institution_id, applicant_id, admission_program_offering_id,
       application_number, status, submitted_at
     ) values
       ($1, $2, $3, $4, $5, 'SUBMITTED', now()),
       ($6, $2, $7, $4, $8, 'SUBMITTED', now())`,
    [
      applicationId,
      institutionId,
      applicantId,
      offeringId,
      `APP-${suffix}`,
      otherApplicationId,
      otherApplicantId,
      `APP2-${suffix}`,
    ],
  );
  await client.query(
    `insert into public.admission_assessment_definitions (id, institution_id, code, name)
     values ($1, $3, $4, $4), ($2, $3, $5, $5)`,
    [definitionA, definitionB, institutionId, `A${suffix}`, `B${suffix}`],
  );
  await client.query(
    `insert into public.admission_program_assessments (
       id, institution_id, admission_program_offering_id, assessment_definition_id, requirement_level, status
     ) values
       ($1, $3, $4, $5, 'REQUIRED', 'ACTIVE'),
       ($2, $3, $4, $6, 'REQUIRED', 'ACTIVE')`,
    [mappingA, mappingB, institutionId, offeringId, definitionA, definitionB],
  );
  await client.query(
    `insert into public.admission_assessment_attempts (
       id, institution_id, application_id, program_assessment_id, assessment_definition_id,
       attempt_number, attempt_status, maximum_marks, pass_marks, score, result,
       evaluated_by, evaluated_at
     ) values (
       $1, $2, $3, $4, $5, 1, 'COMPLETED', 100, 40, 80, 'PASS', $6, now()
     )`,
    [legacyPassId, institutionId, applicationId, mappingA, definitionA, closerId],
  );
  await client.query(
    `insert into public.admission_met_tests (id, institution_id, code, title, status, pass_mark)
     values ($1, $2, $3, 'Synthetic MET', 'PUBLISHED', 40)`,
    [metTestId, institutionId, `MET${suffix}`],
  );
  await client.query(
    `insert into public.admission_met_attempts (
       id, institution_id, met_test_id, application_id, applicant_id, status,
       token_hash, token_expires_at, submitted_at, score, max_score, percentage, result
     ) values (
       $1, $2, $3, $4, $5, 'SUBMITTED', $6, now() + interval '1 day', now(),
       18, 20, 90, 'PASS'
     )`,
    [metPassId, institutionId, metTestId, applicationId, applicantId, `token-${suffix}`],
  );

  return {
    closerId,
    counsellorId,
    metPassId,
    legacyPassId,
    missingAssessmentId: mappingB,
    applicationId,
    otherApplicationId,
    institutionId,
    passes: new Map(),
  };
}

async function recordPass(client: DbClient, fixture: Fixture, mappingId: string) {
  const id = randomUUID();
  await client.query("reset role");
  await client.query(
    `insert into public.admission_assessment_attempts (
       id, institution_id, application_id, program_assessment_id, assessment_definition_id,
       attempt_number, attempt_status, maximum_marks, pass_marks, score, result,
       evaluated_by, evaluated_at
     )
     select $1, institution_id, $2, id, assessment_definition_id,
            1, 'COMPLETED', 100, 40, 80, 'PASS', $3, now()
     from public.admission_program_assessments
     where id = $4`,
    [id, fixture.applicationId, fixture.closerId, mappingId],
  );
  fixture.passes.set(mappingId, id);
  await asUser(client, fixture.closerId);
}

async function asUser(client: DbClient, userId: string) {
  await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  await client.query(
    "select set_config('request.jwt.claims', json_build_object('sub', $1::text)::text, true)",
    [userId],
  );
  await client.query("set local role authenticated");
}

async function expectSqlError(client: DbClient, run: () => Promise<unknown>, pattern: RegExp) {
  await client.query("savepoint issm_expected_error");
  try {
    await expect(run()).rejects.toThrow(pattern);
  } finally {
    await client.query("rollback to savepoint issm_expected_error");
  }
}

async function expectReject(
  client: DbClient,
  fixture: Fixture,
  basis: "MET_PASS" | "LEGACY_ASSESSMENT_PASS",
  metAttemptId: string | null,
  assessmentAttemptId: string | null,
) {
  await expectSqlError(
    client,
    () =>
      client.query(
        `insert into public.admission_r1_decisions (
           institution_id, application_id, decision, basis, met_attempt_id, assessment_attempt_id
         ) values ($1, $2, 'COMPLETED', $3, $4, $5)`,
        [fixture.institutionId, fixture.applicationId, basis, metAttemptId, assessmentAttemptId],
      ),
    /required programme assessments are not all passed|ADMISSIONS_VALIDATION/,
  );
}
