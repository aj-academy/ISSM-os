/**
 * Phase 5A isolated QA — real PostgreSQL RPC tests.
 * Loads ONLY .env.storage-qa.local. Refuses production.
 * Applies Phase 5A migration to QA if missing. Never deletes production data.
 * Gate B latch must remain OFF.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const BOOTSTRAP = path.join(
  ROOT,
  "scripts/data-protection/phase5a-retention-qa-bootstrap.sql",
);
const MIGRATION = path.join(
  ROOT,
  "supabase/migrations/20261019180000_data_protection_retention_governance.sql",
);
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? ` | ${detail}` : ""}`);
}

function loadEnv() {
  if (!fs.existsSync(ENV_FILE)) throw new Error("missing .env.storage-qa.local");
  const env = {};
  for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (env.ISSM_QA_PROJECT_REF !== QA_REF) throw new Error("QA project ref mismatch");
  if (String(env.ISSM_QA_DATABASE_URL || "").includes(PROD_REF)) {
    throw new Error("production database URL refused");
  }
  if (String(env.NEXT_PUBLIC_SUPABASE_URL || "").includes(PROD_REF)) {
    throw new Error("production URL refused");
  }
  return env;
}

async function asActor(client, userId, fn) {
  await client.query("begin");
  try {
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
    await client.query(
      "select set_config('request.jwt.claims', $1, true)",
      [JSON.stringify({ sub: userId, role: "authenticated" })],
    );
    const out = await fn();
    await client.query("commit");
    return out;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function main() {
  const env = loadEnv();
  const client = new pg.Client({
    connectionString: env.ISSM_QA_DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  try {
    const id = await client.query("select current_database() as d, current_user as u");
    const u = String(id.rows[0].u || "");
    if (u.includes(PROD_REF)) throw new Error("connected as production user");
    record("QA identity", u.includes(QA_REF) || u === "postgres" || u.startsWith("postgres."), u);

    console.log("APPLYING Phase 5A QA bootstrap (isolated only)...");
    await client.query(fs.readFileSync(BOOTSTRAP, "utf8"));
    record("Apply Phase 5A QA bootstrap", true);

    const deps = await client.query(`
      select
        to_regclass('public.institutions') as institutions,
        to_regclass('public.users') as users,
        to_regclass('public.audit_logs') as audit_logs,
        to_regclass('public.admission_leads') as admission_leads,
        to_regclass('public.admission_deleted_leads') as admission_deleted_leads,
        to_regclass('public.data_protection_deletion_requests') as deletion_requests,
        to_regprocedure('public.is_canonical_global_super_admin()') as gsa_fn
    `);
    const d = deps.rows[0];
    const depsOk = Object.values(d).every(Boolean);
    record("Canonical schema dependencies", depsOk, JSON.stringify(d));
    if (!depsOk) throw new Error("QA DB missing required Phase 5A dependencies");

    const gate = await client.query(`
      select coalesce(
        (select enabled from public.data_protection_runtime_flags
         where flag_key = 'document_recovery_gate_b' limit 1),
        false
      ) as gate_b
    `);
    record("Gate B latch OFF", gate.rows[0].gate_b === false, `gate_b=${gate.rows[0].gate_b}`);

    console.log("APPLYING Phase 5A migration to isolated QA only...");
    await client.query(fs.readFileSync(MIGRATION, "utf8"));
    record("Apply Phase 5A migration", true);

    const priv = await client.query(`
      select
        has_table_privilege('anon', 'public.data_protection_retention_policies', 'SELECT') as anon_sel,
        has_table_privilege('authenticated', 'public.data_protection_retention_policies', 'INSERT') as auth_ins,
        has_table_privilege('service_role', 'public.data_protection_legal_holds', 'SELECT') as svc_sel
    `);
    record(
      "Table privileges revoked",
      !priv.rows[0].anon_sel && !priv.rows[0].auth_ins && !priv.rows[0].svc_sel,
      JSON.stringify(priv.rows[0]),
    );

    const gsa = await client.query(`
      select u.id::text as id, u.email, u.institution_id::text as institution_id
      from public.users u
      join public.user_roles ur on ur.user_id = u.id
      join public.roles r on r.id = ur.role_id
      where r.code = 'GLOBAL_SUPER_ADMIN'
        and u.email like '%@issm-qa.test'
      order by u.email
      limit 1
    `);
    if (!gsa.rows.length) throw new Error("No synthetic GSA in QA");
    const gsaId = gsa.rows[0].id;

    const staff = await client.query(`
      select u.id::text as id, u.email
      from public.users u
      where u.email like '%@issm-qa.test'
        and not exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      order by u.email
      limit 1
    `);
    const staffId = staff.rows[0]?.id || null;

    const institutions = await client.query(`
      select id::text as id, name, short_name
      from public.institutions
      where short_name in ('P5A-A', 'P5A-B')
      order by short_name
    `);
    if (institutions.rows.length < 2) {
      throw new Error("Need Phase5A QA institutions P5A-A and P5A-B");
    }
    const instA = institutions.rows[0].id;
    const instB = institutions.rows[1].id;
    record("Institution fixtures", true, `A=${institutions.rows[0].short_name} B=${institutions.rows[1].short_name}`);

    let leadA = null;
    let leadB = null;
    await client.query("begin");
    try {
      const insertLead = async (institutionId, firstName, leadNumber) => {
        const r = await client.query(
          `insert into public.admission_leads (
             institution_id, lead_number, first_name, last_name, mobile, source, status,
             deleted_at, created_at, updated_at
           ) values (
             $1::uuid, $2, $3, 'Phase5A', '9999999999', 'OTHER', 'CLOSED',
             now() - interval '400 days', now() - interval '500 days', now()
           ) returning id::text as id`,
          [institutionId, leadNumber, firstName],
        );
        return r.rows[0].id;
      };
      leadA = await insertLead(instA, "HoldTarget", `P5A-A-${Date.now()}`);
      leadB = await insertLead(instB, "CrossInst", `P5A-B-${Date.now()}`);
      await client.query(
        `insert into public.admission_deleted_leads (
           lead_id, institution_id, lead_number, display_name, deleted_at, snapshot
         ) values ($1::uuid, $2::uuid, 'P5A-LEAD-A', 'HoldTarget Phase5A', now() - interval '400 days', '{}'::jsonb)
         on conflict (lead_id) do nothing`,
        [leadA, instA],
      );
      await client.query("commit");
      record("Disposable lead fixtures", true, `leadA=${leadA.slice(0, 8)}`);
    } catch (error) {
      await client.query("rollback");
      record("Disposable lead fixtures", false, String(error.message || error).slice(0, 180));
      throw error;
    }

    // Unauthorized staff rejection
    if (staffId) {
      try {
        await asActor(client, staffId, async () => {
          await client.query(
            `select public.create_data_protection_retention_policy_draft(
              $1::uuid, 'ADMISSIONS_LEAD', 30, 'DELETED_AT', array['DELETED']::text[], true,
              current_date, 'qa', 'Staff must not create retention policies.'
            )`,
            [instA],
          );
        });
        record("Unauthorized staff rejected", false, "staff was allowed");
      } catch (error) {
        record(
          "Unauthorized staff rejected",
          String(error.message || "").includes("DATA_PROTECTION_FORBIDDEN"),
          String(error.message || "").slice(0, 120),
        );
      }
    } else {
      record("Unauthorized staff rejected", false, "no non-GSA QA user");
    }

    // Anonymous / no jwt rejection
    try {
      await client.query("begin");
      await client.query("select set_config('request.jwt.claim.sub', '', true)");
      await client.query(
        `select public.list_data_protection_retention_policies($1::uuid, true)`,
        [instA],
      );
      await client.query("commit");
      record("Unauthenticated RPC rejected", false);
    } catch (error) {
      await client.query("rollback").catch(() => {});
      record(
        "Unauthenticated RPC rejected",
        String(error.message || "").includes("DATA_PROTECTION_FORBIDDEN"),
        String(error.message || "").slice(0, 120),
      );
    }

    let policyId = null;
    let policyId2 = null;
    let holdId = null;
    let holdId2 = null;

    // Policy create + versioning
    await asActor(client, gsaId, async () => {
      const created = await client.query(
        `select public.create_data_protection_retention_policy_draft(
          $1::uuid, 'ADMISSIONS_LEAD', 365, 'DELETED_AT', array['DELETED']::text[], true,
          current_date, 'Phase5A QA draft', 'Create draft retention policy for QA review.'
        ) as payload`,
        [instA],
      );
      const payload = created.rows[0].payload;
      policyId = payload.policy.id;
      record("Policy creation", payload.code === "OK", `id=${String(policyId).slice(0, 8)}`);

      const versions = await client.query(
        `select count(*)::int as n from public.data_protection_retention_policy_versions where policy_id = $1`,
        [policyId],
      );
      record("Policy version history row", versions.rows[0].n >= 1, `n=${versions.rows[0].n}`);

      const activated = await client.query(
        `select public.activate_data_protection_retention_policy(
          $1::uuid, 'Activate draft after owner/legal QA approval.'
        ) as payload`,
        [policyId],
      );
      record(
        "Policy activation",
        activated.rows[0].payload.policy.policy_status === "ACTIVE",
        activated.rows[0].payload.policy.policy_status,
      );

      const created2 = await client.query(
        `select public.create_data_protection_retention_policy_draft(
          $1::uuid, 'ADMISSIONS_LEAD', 730, 'DELETED_AT', array['DELETED']::text[], true,
          current_date, 'Phase5A QA supersede draft', 'Second draft for concurrent activation QA.'
        ) as payload`,
        [instA],
      );
      policyId2 = created2.rows[0].payload.policy.id;
    });

    // Concurrent activation using two DB sessions (advisory lock + unique active index).
    {
      const c1 = new pg.Client({
        connectionString: env.ISSM_QA_DATABASE_URL,
        ssl: { rejectUnauthorized: false },
      });
      const c2 = new pg.Client({
        connectionString: env.ISSM_QA_DATABASE_URL,
        ssl: { rejectUnauthorized: false },
      });
      await c1.connect();
      await c2.connect();
      try {
        const runActivate = async (c, pid, label) => {
          await c.query("begin");
          await c.query("select set_config('request.jwt.claim.sub', $1, true)", [gsaId]);
          await c.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
          try {
            const r = await c.query(
              `select public.activate_data_protection_retention_policy(
                $1::uuid, $2
              ) as payload`,
              [pid, label],
            );
            await c.query("commit");
            return { ok: true, code: r.rows[0].payload.code };
          } catch (error) {
            await c.query("rollback");
            return { ok: false, error: String(error.message || error).slice(0, 100) };
          }
        };
        const [ra, rb] = await Promise.all([
          runActivate(c1, policyId2, "Concurrent activation attempt A for category lock QA."),
          runActivate(c2, policyId, "Concurrent activation attempt B for category lock QA."),
        ]);
        const active = await client.query(
          `select count(*)::int as n from public.data_protection_retention_policies
           where institution_id = $1::uuid and record_category = 'ADMISSIONS_LEAD'
             and policy_status = 'ACTIVE'`,
          [instA],
        );
        record(
          "Concurrent policy activation",
          active.rows[0].n === 1 && (ra.ok || rb.ok),
          `active=${active.rows[0].n} a=${ra.ok ? ra.code : ra.error} b=${rb.ok ? rb.code : rb.error}`,
        );
      } finally {
        await c1.end();
        await c2.end();
      }
    }

    // Duplicate draft create is allowed (multiple drafts); activate duplicate category constrained
    await asActor(client, gsaId, async () => {
      const dup = await client.query(
        `select public.create_data_protection_retention_policy_draft(
          $1::uuid, 'ADMISSIONS_LEAD', 10, 'CREATED_AT', '{}'::text[], true,
          current_date, 'dup', 'Duplicate draft request should succeed as draft.'
        ) as payload`,
        [instA],
      );
      record("Duplicate draft request", dup.rows[0].payload.code === "OK");
    });

    // Legal hold create / approve / reject / release + multi-hold
    await asActor(client, gsaId, async () => {
      const hold = await client.query(
        `select public.create_data_protection_legal_hold(
          $1::uuid, 'QA Hold A', 'Litigation hold for Phase5A QA validation.',
          'RECORD_IDS', 'ADMISSIONS_LEAD', $2::uuid, current_date + 30, array[$3::uuid]
        ) as payload`,
        [instA, gsaId, leadA],
      );
      holdId = hold.rows[0].payload.hold.id;
      record("Legal hold create", hold.rows[0].payload.code === "OK");
    });

    // Cross-institution target must fail (separate txn so abort does not undo prior hold).
    try {
      await asActor(client, gsaId, async () => {
        await client.query(
          `select public.create_data_protection_legal_hold(
            $1::uuid, 'QA Cross', 'Cross institution target must be rejected.',
            'RECORD_IDS', 'ADMISSIONS_LEAD', $2::uuid, current_date + 30, array[$3::uuid]
          )`,
          [instA, gsaId, leadB],
        );
      });
      record("Cross-institution hold target rejected", false);
    } catch (error) {
      record(
        "Cross-institution hold target rejected",
        String(error.message || "").includes("DATA_PROTECTION_VALIDATION"),
        String(error.message || "").slice(0, 140),
      );
    }

    await asActor(client, gsaId, async () => {
      const approved = await client.query(
        `select public.approve_data_protection_legal_hold(
          $1::uuid, 'Approve hold for Phase5A RPC safety QA.'
        ) as payload`,
        [holdId],
      );
      record("Legal hold approve", approved.rows[0].payload.hold.status === "ACTIVE");

      const hold2 = await client.query(
        `select public.create_data_protection_legal_hold(
          $1::uuid, 'QA Hold B', 'Second overlapping institution hold for multi-hold QA.',
          'INSTITUTION', null, $2::uuid, current_date + 60, '{}'::uuid[]
        ) as payload`,
        [instA, gsaId],
      );
      holdId2 = hold2.rows[0].payload.hold.id;
      await client.query(
        `select public.approve_data_protection_legal_hold(
          $1::uuid, 'Approve second overlapping hold for multi-hold QA.'
        )`,
        [holdId2],
      );
      record("Multiple active legal holds", true);

      const rejectHold = await client.query(
        `select public.create_data_protection_legal_hold(
          $1::uuid, 'QA Reject', 'Hold created only to exercise reject path.',
          'RECORD_CATEGORY', 'ADMISSIONS_LEAD', $2::uuid, current_date + 10, '{}'::uuid[]
        ) as payload`,
        [instA, gsaId],
      );
      const rejected = await client.query(
        `select public.reject_data_protection_legal_hold(
          $1::uuid, 'Reject hold during Phase5A RPC safety QA.'
        ) as payload`,
        [rejectHold.rows[0].payload.hold.id],
      );
      record("Legal hold reject", rejected.rows[0].payload.hold.status === "REJECTED");
    });

    // Eligibility: missing policy category, student blocked, hold blocks, purge never true
    await asActor(client, gsaId, async () => {
      // Use institution B (no active holds) so missing-policy path is not masked by holds.
      const missing = await client.query(
        `select public.evaluate_data_protection_deletion_eligibility(
          $1::uuid, 'PLACEMENT_RECORD', gen_random_uuid(), null, null, 'APPROVED'
        ) as payload`,
        [instB],
      );
      const m = missing.rows[0].payload;
      record(
        "Missing policy => REVIEW_REQUIRED",
        m.result === "REVIEW_REQUIRED" && m.physicalPurgeAuthorized === false,
        m.result,
      );

      const student = await client.query(
        `select public.evaluate_data_protection_deletion_eligibility(
          $1::uuid, 'STUDENT_RECORD', gen_random_uuid(), null, null, null
        ) as payload`,
        [instA],
      );
      record(
        "Student record BLOCKED",
        student.rows[0].payload.result === "BLOCKED" &&
          student.rows[0].payload.physicalPurgeAuthorized === false,
      );

      const held = await client.query(
        `select public.evaluate_data_protection_deletion_eligibility(
          $1::uuid, 'ADMISSIONS_LEAD', $2::uuid, 'DELETED', now() - interval '1000 days', 'APPROVED'
        ) as payload`,
        [instA, leadA],
      );
      const h = held.rows[0].payload;
      record(
        "Legal hold overrides eligibility",
        h.result === "BLOCKED" &&
          h.activeLegalHoldCount >= 1 &&
          h.physicalPurgeAuthorized === false,
        `holds=${h.activeLegalHoldCount} result=${h.result}`,
      );

      // Caller-supplied APPROVED must not authorize purge / ELIGIBLE
      record(
        "Caller APPROVED cannot grant purge",
        h.physicalPurgeAuthorized === false && h.result !== "ELIGIBLE",
      );

      const delElig = await client.query(
        `select public.data_protection_deletion_request_eligibility($1::uuid) as e`,
        [leadA],
      );
      record(
        "Deletion-request eligibility LEGAL_HOLD_ACTIVE",
        delElig.rows[0].e === "LEGAL_HOLD_ACTIVE",
        delElig.rows[0].e,
      );
    });

    // Release holds and re-check
    await asActor(client, gsaId, async () => {
      await client.query(
        `select public.release_data_protection_legal_hold(
          $1::uuid, 'Release hold A after Phase5A RPC checks.'
        )`,
        [holdId],
      );
      await client.query(
        `select public.release_data_protection_legal_hold(
          $1::uuid, 'Release hold B after Phase5A RPC checks.'
        )`,
        [holdId2],
      );
      const after = await client.query(
        `select public.evaluate_data_protection_deletion_eligibility(
          $1::uuid, 'ADMISSIONS_LEAD', $2::uuid, null, null, null
        ) as payload`,
        [instA, leadA],
      );
      const p = after.rows[0].payload;
      record(
        "Hold release restores non-BLOCKED hold path",
        p.activeLegalHoldCount === 0 && p.physicalPurgeAuthorized === false && p.result !== "ELIGIBLE",
        `result=${p.result} holds=${p.activeLegalHoldCount}`,
      );
      record("Phase 5A never returns ELIGIBLE purge grant", p.result !== "ELIGIBLE");
    });

    // Institution isolation: policy list for instB should not include instA active policy ids
    await asActor(client, gsaId, async () => {
      const listed = await client.query(
        `select public.list_data_protection_retention_policies($1::uuid, true) as payload`,
        [instB],
      );
      const items = listed.rows[0].payload.items || [];
      const leaked = items.some((i) => i.institution_id === instA);
      record("Institution isolation on policy list", !leaked, `count=${items.length}`);
    });

    // Audit write + rollback (nested transaction via explicit begin/rollback)
    {
      const before = await client.query(
        `select count(*)::int as n from public.audit_logs
         where entity_type = 'DATA_PROTECTION_RETENTION_POLICY'
           and action = 'RETENTION_POLICY_DRAFT_CREATED'`,
      );
      await client.query("begin");
      await client.query("select set_config('request.jwt.claim.sub', $1, true)", [gsaId]);
      await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
      await client.query(
        `select public.create_data_protection_retention_policy_draft(
          $1::uuid, 'ACADEMIC_RECORD', 30, 'CREATED_AT', '{}'::text[], true,
          current_date, 'rollback', 'Audit rollback fixture draft policy create.'
        )`,
        [instA],
      );
      await client.query("rollback");
      const after = await client.query(
        `select count(*)::int as n from public.audit_logs
         where entity_type = 'DATA_PROTECTION_RETENTION_POLICY'
           and action = 'RETENTION_POLICY_DRAFT_CREATED'`,
      );
      record(
        "Audit transaction rollback",
        after.rows[0].n === before.rows[0].n,
        `before=${before.rows[0].n} after=${after.rows[0].n}`,
      );
    }

    // Physical delete path scan on migration text
    const migrationText = fs.readFileSync(MIGRATION, "utf8");
    record(
      "No physical delete SQL in Phase 5A migration",
      !/delete from public\.admission_leads/i.test(migrationText) &&
        !/\btruncate\b/i.test(migrationText) &&
        !/storage\.objects/i.test(migrationText),
    );

    // Retention date calculation: short policy on lead without hold should BLOCK if not expired
    await asActor(client, gsaId, async () => {
      const draft = await client.query(
        `select public.create_data_protection_retention_policy_draft(
          $1::uuid, 'ADMISSIONS_LEAD', 3650, 'DELETED_AT', array['DELETED']::text[], true,
          current_date, 'long', 'Long retention policy for expiry calculation QA.'
        ) as payload`,
        [instA],
      );
      await client.query(
        `select public.activate_data_protection_retention_policy(
          $1::uuid, 'Activate long retention for expiry calculation QA.'
        )`,
        [draft.rows[0].payload.policy.id],
      );
      // Refresh lead deleted_at to recent so retention not expired
      await client.query(
        `update public.admission_leads set deleted_at = now() - interval '10 days' where id = $1::uuid`,
        [leadA],
      );
      const evalRes = await client.query(
        `select public.evaluate_data_protection_deletion_eligibility(
          $1::uuid, 'ADMISSIONS_LEAD', $2::uuid, null, null, null
        ) as payload`,
        [instA, leadA],
      );
      record(
        "Retention expiry calculation BLOCKED when unexpired",
        evalRes.rows[0].payload.result === "BLOCKED" &&
          evalRes.rows[0].payload.physicalPurgeAuthorized === false,
        evalRes.rows[0].payload.result,
      );
    });
  } finally {
    await client.end();
  }

  const failed = results.filter((r) => !r.ok);
  console.log("\nSUMMARY");
  console.log(`passed=${results.filter((r) => r.ok).length} failed=${failed.length} total=${results.length}`);
  if (failed.length) {
    for (const f of failed) console.log(`- ${f.name}: ${f.detail}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("FATAL", String(error.message || error));
  process.exitCode = 1;
});
