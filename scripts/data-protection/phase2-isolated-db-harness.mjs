/**
 * Isolated PostgreSQL security harness for Data Protection Phase 2.
 * Does NOT connect to production / ulfpefapjpglqrqbmgxp.
 */
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const DATA_DIR = path.join(ROOT, ".tmp-phase2-db", "data", "db");
const PORT = Number(process.env.PHASE2_PG_PORT || 55433);

const IDS = {
  instA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  instB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  gsa: "11111111-1111-4111-8111-111111111111",
  legacySa: "22222222-2222-4222-8222-222222222222",
  counsellorA: "33333333-3333-4333-8333-333333333333",
  managerA: "44444444-4444-4444-8444-444444444444",
  counsellorB: "55555555-5555-4555-8555-555555555555",
  faculty: "66666666-6666-4666-8666-666666666666",
  leadA1: "a1000000-0000-4000-8000-000000000001",
  leadA2: "a1000000-0000-4000-8000-000000000002",
  leadA3: "a1000000-0000-4000-8000-000000000003",
  leadA4: "a1000000-0000-4000-8000-000000000004",
  leadB1: "b1000000-0000-4000-8000-000000000001",
  leadActive: "a1000000-0000-4000-8000-000000000099",
};

const results = [];

function pass(name) {
  results.push({ name, ok: true });
  console.log(`PASS  ${name}`);
}

function fail(name, detail) {
  results.push({ name, ok: false, detail: String(detail) });
  console.error(`FAIL  ${name}: ${detail}`);
}

async function asUser(client, userId, fn) {
  await client.query("begin");
  try {
    await client.query("set local role authenticated");
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const out = await fn();
    await client.query("commit");
    return out;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      /* ignore */
    }
    throw error;
  }
}

async function rpc(client, userId, sql, params = []) {
  return asUser(client, userId, async () => {
    const { rows } = await client.query(sql, params);
    return rows[0]?.result ?? rows[0];
  });
}

async function adminQuery(client, sql, params = []) {
  const { rows } = await client.query(sql, params);
  return rows;
}

function readSql(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

async function seed(client) {
  await client.query(`
    insert into public.institutions (id, name, short_name) values
      ($1, 'Institution A', 'A'),
      ($2, 'Institution B', 'B')
    on conflict (id) do nothing
  `, [IDS.instA, IDS.instB]);

  const users = [
    [IDS.gsa, IDS.instA, "gsa@issm.test", "GSA"],
    [IDS.legacySa, IDS.instA, "legacy-sa@issm.test", "Legacy SA"],
    [IDS.counsellorA, IDS.instA, "counsellor-a@issm.test", "Counsellor A"],
    [IDS.managerA, IDS.instA, "manager-a@issm.test", "Manager A"],
    [IDS.counsellorB, IDS.instB, "counsellor-b@issm.test", "Counsellor B"],
    [IDS.faculty, IDS.instA, "faculty@issm.test", "Faculty"],
  ];
  for (const [id, inst, email, name] of users) {
    await client.query(
      `insert into public.users (id, institution_id, email, full_name)
       values ($1,$2,$3,$4) on conflict (id) do nothing`,
      [id, inst, email, name],
    );
  }

  await client.query(`
    insert into public.user_roles (user_id, role_id, status)
    select $1, r.id, 'ACTIVE' from public.roles r where r.code = 'GLOBAL_SUPER_ADMIN'
    on conflict do nothing
  `, [IDS.gsa]);
  await client.query(`
    insert into public.user_roles (user_id, role_id, status)
    select $1, r.id, 'ACTIVE' from public.roles r where r.code = 'SUPER_ADMIN'
    on conflict do nothing
  `, [IDS.legacySa]);
  await client.query(`
    insert into public.user_roles (user_id, role_id, status)
    select $1, r.id, 'ACTIVE' from public.roles r where r.code = 'FACULTY'
    on conflict do nothing
  `, [IDS.faculty]);

  for (const [uid, inst, code] of [
    [IDS.counsellorA, IDS.instA, "COUNSELLOR"],
    [IDS.managerA, IDS.instA, "ADMISSIONS_MANAGER"],
    [IDS.counsellorB, IDS.instB, "COUNSELLOR"],
  ]) {
    await client.query(
      `insert into public.admissions_staff_memberships (user_id, institution_id, role_code, status)
       values ($1,$2,$3,'ACTIVE')`,
      [uid, inst, code],
    );
    await client.query(
      `insert into public.user_module_access (user_id, module_code, status)
       values ($1,'ADMISSIONS','ACTIVE') on conflict do nothing`,
      [uid],
    );
  }
  await client.query(
    `insert into public.user_module_access (user_id, module_code, status)
     values ($1,'ADMISSIONS','ACTIVE') on conflict do nothing`,
    [IDS.gsa],
  );
  await client.query(
    `insert into public.user_module_access (user_id, module_code, status)
     values ($1,'ACADEMICS','ACTIVE') on conflict do nothing`,
    [IDS.faculty],
  );

  async function softLead(id, inst, number, status = "NEW") {
    await client.query(
      `insert into public.admission_leads (
         id, institution_id, lead_number, first_name, last_name, source, status,
         email_normalized, mobile_normalized, deleted_at, deleted_by
       ) values ($1,$2,$3,'Soft','Lead','WALK_IN',$4,'soft@x.test','919999999999', now(), $5)`,
      [id, inst, number, status, IDS.counsellorA],
    );
    await client.query(
      `insert into public.admission_deleted_leads (
         institution_id, lead_id, lead_number, display_name, source, status_before,
         deleted_by, deleted_by_name, deleted_at
       ) values ($1,$2,$3,'Soft Lead','WALK_IN',$4,$5,'Counsellor A', now())`,
      [inst, id, number, status, IDS.counsellorA],
    );
  }

  await softLead(IDS.leadA1, IDS.instA, "ISSM-LEAD-2026-000001");
  await softLead(IDS.leadA2, IDS.instA, "ISSM-LEAD-2026-000002");
  await softLead(IDS.leadA3, IDS.instA, "ISSM-LEAD-2026-000003");
  await softLead(IDS.leadA4, IDS.instA, "ISSM-LEAD-2026-000004", "CONVERTED");
  await softLead(IDS.leadB1, IDS.instB, "ISSM-LEAD-2026-000101");

  await client.query(
    `update public.admission_leads
     set converted_application_id = 'c1000000-0000-4000-8000-000000000001',
         converted_applicant_id = 'c2000000-0000-4000-8000-000000000001'
     where id = $1`,
    [IDS.leadA4],
  );

  await client.query(
    `insert into public.admission_leads (
       id, institution_id, lead_number, first_name, last_name, source, status
     ) values ($1,$2,'ISSM-LEAD-2026-000099','Active','Lead','WALK_IN','NEW')`,
    [IDS.leadActive, IDS.instA],
  );

  await client.query(
    `insert into public.admission_lead_followups (institution_id, lead_id, summary)
     values ($1,$2,'followup')`,
    [IDS.instA, IDS.leadA1],
  );
  await client.query(
    `insert into public.student_profiles (institution_id, full_name)
     values ($1,'Should Not Change')`,
    [IDS.instA],
  );
}

async function main() {
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: "postgres",
    password: "phase2_isolated",
    port: PORT,
    persistent: false,
  });

  console.log("Starting isolated PostgreSQL on", PORT);
  await pg.initialise();
  await pg.start();

  const client = new Client({
    host: "127.0.0.1",
    port: PORT,
    user: "postgres",
    password: "phase2_isolated",
    database: "postgres",
  });
  await client.connect();

  try {
    console.log("Applying bootstrap…");
    await client.query(fs.readFileSync(path.join(__dirname, "phase2-isolated-bootstrap.sql"), "utf8"));

    console.log("Applying Phase 1 restore migration…");
    await client.query(
      readSql("supabase/migrations/20261015133000_data_protection_admission_lead_restore.sql"),
    );

    console.log("Applying Phase 2 deletion requests migration…");
    await client.query(
      readSql("supabase/migrations/20261015180000_data_protection_deletion_requests.sql"),
    );

    // Schema verification
    const tables = await adminQuery(
      client,
      `select to_regclass('public.data_protection_deletion_requests') as t,
              to_regclass('public.data_protection_deletion_request_counters') as c`,
    );
    if (tables[0]?.t && tables[0]?.c) pass("migration_tables");
    else fail("migration_tables", JSON.stringify(tables[0]));

    const fns = await adminQuery(
      client,
      `select proname from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname='public' and proname in (
         'create_data_protection_deletion_request',
         'approve_data_protection_deletion_request',
         'reject_data_protection_deletion_request',
         'cancel_data_protection_deletion_request',
         'list_data_protection_deletion_requests',
         'preview_data_protection_deletion_request',
         'restore_admission_deleted_lead'
       )`,
    );
    if (fns.length === 7) pass("migration_rpcs");
    else fail("migration_rpcs", `count=${fns.length}`);

    const rls = await adminQuery(
      client,
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity
       from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relname='data_protection_deletion_requests'`,
    );
    if (rls[0]?.relrowsecurity && rls[0]?.relforcerowsecurity) pass("migration_rls_forced");
    else fail("migration_rls_forced", JSON.stringify(rls[0]));

    const grants = await adminQuery(
      client,
      `select has_table_privilege('authenticated','public.data_protection_deletion_requests','select') as sel,
              has_table_privilege('authenticated','public.data_protection_deletion_requests','insert') as ins,
              has_function_privilege('authenticated','public.create_data_protection_deletion_request(uuid,text,text)','execute') as create_ok,
              has_function_privilege('anon','public.approve_data_protection_deletion_request(uuid,text,text,text)','execute') as anon_approve`,
    );
    if (!grants[0].sel && !grants[0].ins && grants[0].create_ok && !grants[0].anon_approve) {
      pass("migration_grants");
    } else fail("migration_grants", JSON.stringify(grants[0]));

    await seed(client);
    console.log("Seeded synthetic institutions/users/leads");

    // --- Workflow ---
    let create = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA1, "Please review this soft-deleted lead for governance.", "client-req-0001"],
    );
    if (create.code === "CREATED" && create.requestReference) pass("create_valid_request");
    else fail("create_valid_request", JSON.stringify(create));
    const requestId = create.id;
    const requestRef = create.requestReference;

    create = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA1, "short", "client-req-0002"],
    );
    if (create.code === "VALIDATION_ERROR") pass("reject_invalid_reason");
    else fail("reject_invalid_reason", JSON.stringify(create));

    create = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadB1, "Cross institution attempt should fail as not found.", "client-req-0003"],
    );
    if (create.code === "NOT_FOUND") pass("reject_cross_institution_create");
    else fail("reject_cross_institution_create", JSON.stringify(create));

    create = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadActive, "Active lead should not be requestable.", "client-req-0004"],
    );
    if (create.code === "LEAD_NOT_DELETED") pass("reject_active_lead");
    else fail("reject_active_lead", JSON.stringify(create));

    create = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA1, "Duplicate pending must be blocked for same lead.", "client-req-0005"],
    );
    if (create.code === "DUPLICATE_PENDING") pass("prevent_duplicate_pending");
    else fail("prevent_duplicate_pending", JSON.stringify(create));

    const refs = await adminQuery(
      client,
      `select count(distinct request_reference)=count(*) as ok from public.data_protection_deletion_requests`,
    );
    if (refs[0]?.ok) pass("request_reference_unique");
    else fail("request_reference_unique", JSON.stringify(refs[0]));

    // Faculty / placements cannot create
    create = await rpc(
      client,
      IDS.faculty,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA2, "Faculty should not create deletion requests here.", "client-req-0006"],
    );
    if (create.code === "NOT_AUTHORIZED") pass("faculty_denied_create");
    else fail("faculty_denied_create", JSON.stringify(create));

    // Anonymous: no jwt -> NOT_AUTHORIZED
    await client.query("begin");
    await client.query("set local role authenticated");
    await client.query(`select set_config('request.jwt.claim.sub', '', true)`);
    const anonCreate = (
      await client.query(
        `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
        [IDS.leadA2, "Anonymous actor should be denied clearly here.", "client-req-anon"],
      )
    ).rows[0].result;
    await client.query("commit");
    if (anonCreate.code === "NOT_AUTHORIZED") pass("anonymous_denied");
    else fail("anonymous_denied", JSON.stringify(anonCreate));

    // Preview + retention warning
    let preview = await rpc(
      client,
      IDS.gsa,
      `select public.preview_data_protection_deletion_request($1) as result`,
      [requestId],
    );
    if (
      preview.code === "OK" &&
      Array.isArray(preview.warnings) &&
      preview.warnings.some((w) => String(w).includes("Retention policy not configured")) &&
      preview.purgeAuthorized === false
    ) {
      pass("preview_retention_and_no_purge");
    } else fail("preview_retention_and_no_purge", JSON.stringify(preview));

    // Dependency warning on converted lead
    const depCreate = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA4, "Converted dependency lead governance review request.", "client-req-dep"],
    );
    const depPreview = await rpc(
      client,
      IDS.gsa,
      `select public.preview_data_protection_deletion_request($1) as result`,
      [depCreate.id],
    );
    if (
      depPreview.code === "OK" &&
      depPreview.warnings.some((w) => String(w).toLowerCase().includes("application"))
    ) {
      pass("dependency_warnings");
    } else fail("dependency_warnings", JSON.stringify(depPreview));

    // Cross-institution preview denial (counsellor B)
    const leak = await rpc(
      client,
      IDS.counsellorB,
      `select public.preview_data_protection_deletion_request($1) as result`,
      [requestId],
    );
    if (leak.code === "NOT_AUTHORIZED" && !leak.requestReference && !leak.displayName) {
      pass("cross_institution_preview_no_leak");
    } else fail("cross_institution_preview_no_leak", JSON.stringify(leak));

    // Self-approval denied
    // Make GSA also requester for a separate request, then try approve as same user.
    // Use manager create + gsa approve normally; self-approval: have gsa create then approve.
    // Ensure GSA can create via module admin path.
    const gsaReq = await rpc(
      client,
      IDS.gsa,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA2, "GSA created request used for self-approval denial.", "client-req-self"],
    );
    const selfApprove = await rpc(
      client,
      IDS.gsa,
      `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
      [
        gsaReq.id,
        "Trying to approve my own request should be denied.",
        gsaReq.requestReference,
        "client-approve-self",
      ],
    );
    if (selfApprove.code === "SELF_APPROVAL_DENIED") pass("requester_self_approval_denied");
    else fail("requester_self_approval_denied", JSON.stringify(selfApprove));

    // Legacy SUPER_ADMIN denied
    const legacy = await rpc(
      client,
      IDS.legacySa,
      `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
      [requestId, "Legacy SA must not approve deletion requests.", requestRef, "client-legacy"],
    );
    if (legacy.code === "NOT_AUTHORIZED") pass("legacy_super_admin_denied");
    else fail("legacy_super_admin_denied", JSON.stringify(legacy));

    // Institution manager cannot approve
    const mgrApprove = await rpc(
      client,
      IDS.managerA,
      `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
      [requestId, "Manager must not approve deletion requests.", requestRef, "client-mgr"],
    );
    if (mgrApprove.code === "NOT_AUTHORIZED") pass("institution_admin_denied_approve");
    else fail("institution_admin_denied_approve", JSON.stringify(mgrApprove));

    // Staff cannot approve
    const staffApprove = await rpc(
      client,
      IDS.counsellorA,
      `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
      [requestId, "Counsellor must not approve deletion requests.", requestRef, "client-staff"],
    );
    if (staffApprove.code === "NOT_AUTHORIZED") pass("staff_denied_approve");
    else fail("staff_denied_approve", JSON.stringify(staffApprove));

    // Snapshot lead + students before approve
    const beforeLead = (
      await adminQuery(
        client,
        `select deleted_at, status, converted_application_id from public.admission_leads where id=$1`,
        [IDS.leadA1],
      )
    )[0];
    const beforeStudents = (
      await adminQuery(client, `select count(*)::int as n from public.student_profiles`)
    )[0].n;
    const beforeJobs = (
      await adminQuery(client, `select count(*)::int as n from public.admission_communication_jobs`)
    )[0].n;
    const beforeDomain = (
      await adminQuery(
        client,
        `select count(*)::int as n from public.audit_logs where action like 'DOMAIN_EVENT:%'`,
      )
    )[0].n;

    // Valid approve by GSA
    const approved = await rpc(
      client,
      IDS.gsa,
      `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
      [
        requestId,
        "Governance review approved without authorizing purge.",
        requestRef,
        "client-approve-1",
      ],
    );
    if (approved.code === "APPROVED" && approved.purgeAuthorized === false) pass("approve_pending");
    else fail("approve_pending", JSON.stringify(approved));

    const afterLead = (
      await adminQuery(
        client,
        `select deleted_at, status, converted_application_id from public.admission_leads where id=$1`,
        [IDS.leadA1],
      )
    )[0];
    if (
      String(afterLead.deleted_at) === String(beforeLead.deleted_at) &&
      afterLead.status === beforeLead.status &&
      afterLead.converted_application_id === beforeLead.converted_application_id
    ) {
      pass("no_lead_mutation_on_approve");
    } else fail("no_lead_mutation_on_approve", JSON.stringify({ beforeLead, afterLead }));

    const afterStudents = (
      await adminQuery(client, `select count(*)::int as n from public.student_profiles`)
    )[0].n;
    if (afterStudents === beforeStudents) pass("no_student_data_changes");
    else fail("no_student_data_changes", `${beforeStudents}->${afterStudents}`);

    const afterJobs = (
      await adminQuery(client, `select count(*)::int as n from public.admission_communication_jobs`)
    )[0].n;
    const afterDomain = (
      await adminQuery(
        client,
        `select count(*)::int as n from public.audit_logs where action like 'DOMAIN_EVENT:%'`,
      )
    )[0].n;
    if (afterJobs === beforeJobs && afterDomain === beforeDomain) pass("no_communication_replay");
    else fail("no_communication_replay", JSON.stringify({ beforeJobs, afterJobs, beforeDomain, afterDomain }));

    const physical = (
      await adminQuery(client, `select count(*)::int as n from public.admission_leads where id=$1`, [
        IDS.leadA1,
      ])
    )[0].n;
    if (physical === 1) pass("no_permanent_deletion");
    else fail("no_permanent_deletion", `count=${physical}`);

    // Reject path on another request
    const rejectCreate = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA3, "Request that will be rejected by Global Super Admin.", "client-rej-create"],
    );
    const rejected = await rpc(
      client,
      IDS.gsa,
      `select public.reject_data_protection_deletion_request($1,$2,$3) as result`,
      [rejectCreate.id, "Rejected after reviewing impact preview carefully.", "client-rej-1"],
    );
    if (rejected.code === "REJECTED") pass("reject_pending");
    else fail("reject_pending", JSON.stringify(rejected));

    // Terminal replay
    const replay = await rpc(
      client,
      IDS.gsa,
      `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
      [
        requestId,
        "Replay against terminal approved request should fail.",
        requestRef,
        "client-replay",
      ],
    );
    if (replay.code === "INVALID_STATE" || replay.code === "ALREADY_APPROVED") {
      pass("reject_repeated_terminal");
    } else fail("reject_repeated_terminal", JSON.stringify(replay));

    // Historical decision remains
    const hist = (
      await adminQuery(
        client,
        `select status, decision_reason is not null as has_reason from public.data_protection_deletion_requests where id=$1`,
        [requestId],
      )
    )[0];
    if (hist.status === "APPROVED" && hist.has_reason) pass("historical_decision_retained");
    else fail("historical_decision_retained", JSON.stringify(hist));

    // Cancel own pending
    const cancelCreate = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA2, "Will cancel my own pending deletion review request.", "client-cancel-create"],
    );
    // leadA2 may still have GSA pending from self-approval test
    let cancelTarget = cancelCreate;
    if (cancelCreate.code === "DUPLICATE_PENDING") {
      // cancel the GSA-owned pending via not authorized for counsellor... create on restored? use lead from dep
      // Cancel GSA pending as counsellor should fail; create new lead seed dynamically
      const newLead = "a1000000-0000-4000-8000-000000000077";
      await client.query(
        `insert into public.admission_leads (id, institution_id, lead_number, first_name, last_name, status, deleted_at, deleted_by)
         values ($1,$2,'ISSM-LEAD-2026-000077','Cancel','Lead','NEW', now(), $3)`,
        [newLead, IDS.instA, IDS.counsellorA],
      );
      await client.query(
        `insert into public.admission_deleted_leads (institution_id, lead_id, lead_number, display_name, status_before, deleted_by, deleted_by_name)
         values ($1,$2,'ISSM-LEAD-2026-000077','Cancel Lead','NEW',$3,'Counsellor A')`,
        [IDS.instA, newLead, IDS.counsellorA],
      );
      cancelTarget = await rpc(
        client,
        IDS.counsellorA,
        `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
        [newLead, "Will cancel my own pending deletion review request.", "client-cancel-create-2"],
      );
    }
    const cancelled = await rpc(
      client,
      IDS.counsellorA,
      `select public.cancel_data_protection_deletion_request($1,$2) as result`,
      [cancelTarget.id, "client-cancel-1"],
    );
    if (cancelled.code === "CANCELLED") pass("cancel_own_pending");
    else fail("cancel_own_pending", JSON.stringify({ cancelTarget, cancelled }));

    // Cancel by another user denied
    const otherCreate = await rpc(
      client,
      IDS.managerA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [IDS.leadA3, "Manager creates request counsellor must not cancel.", "client-other-create"],
    );
    // leadA3 may already be REJECTED terminal - need fresh lead
    let otherTarget = otherCreate;
    if (otherCreate.code !== "CREATED") {
      const newLead2 = "a1000000-0000-4000-8000-000000000088";
      await client.query(
        `insert into public.admission_leads (id, institution_id, lead_number, first_name, last_name, status, deleted_at)
         values ($1,$2,'ISSM-LEAD-2026-000088','Other','Lead','NEW', now())`,
        [newLead2, IDS.instA],
      );
      await client.query(
        `insert into public.admission_deleted_leads (institution_id, lead_id, lead_number, display_name, status_before)
         values ($1,$2,'ISSM-LEAD-2026-000088','Other Lead','NEW')`,
        [IDS.instA, newLead2],
      );
      otherTarget = await rpc(
        client,
        IDS.managerA,
        `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
        [newLead2, "Manager creates request counsellor must not cancel.", "client-other-create-2"],
      );
    }
    const cancelOther = await rpc(
      client,
      IDS.counsellorA,
      `select public.cancel_data_protection_deletion_request($1,$2) as result`,
      [otherTarget.id, "client-cancel-other"],
    );
    if (cancelOther.code === "NOT_AUTHORIZED") pass("cancel_by_other_denied");
    else fail("cancel_by_other_denied", JSON.stringify({ otherTarget, cancelOther }));

    // Restored lead cannot be approved
    const restoreLead = "a1000000-0000-4000-8000-000000000055";
    await client.query(
      `insert into public.admission_leads (id, institution_id, lead_number, first_name, last_name, status, deleted_at, deleted_by)
       values ($1,$2,'ISSM-LEAD-2026-000055','Restore','Lead','NEW', now(), $3)`,
      [restoreLead, IDS.instA, IDS.counsellorA],
    );
    await client.query(
      `insert into public.admission_deleted_leads (institution_id, lead_id, lead_number, display_name, status_before, deleted_by, deleted_by_name)
       values ($1,$2,'ISSM-LEAD-2026-000055','Restore Lead','NEW',$3,'Counsellor A')`,
      [IDS.instA, restoreLead, IDS.counsellorA],
    );
    const restoreReq = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [restoreLead, "Request before restore should become ineligible after.", "client-restore-req"],
    );
    // Restore via Phase 1 RPC as GSA
    const restored = await rpc(
      client,
      IDS.gsa,
      `select public.restore_admission_deleted_lead($1,$2,$3) as result`,
      [restoreLead, "ISSM-LEAD-2026-000055", "restore-client-1"],
    );
    const approveRestored = await rpc(
      client,
      IDS.gsa,
      `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
      [
        restoreReq.id,
        "Should not approve because lead was restored already.",
        restoreReq.requestReference,
        "client-approve-restored",
      ],
    );
    if (
      (restored.code === "RESTORED" || restored.code === "ALREADY_RESTORED") &&
      approveRestored.code === "LEAD_RESTORED"
    ) {
      pass("restored_lead_not_approvable");
    } else {
      fail("restored_lead_not_approvable", JSON.stringify({ restored, restoreReq, approveRestored }));
    }

    // Historical request still readable after restore
    const histPreview = await rpc(
      client,
      IDS.gsa,
      `select public.preview_data_protection_deletion_request($1) as result`,
      [restoreReq.id],
    );
    if (histPreview.code === "OK" && histPreview.status === "PENDING") {
      pass("historical_request_after_restore");
    } else fail("historical_request_after_restore", JSON.stringify(histPreview));

    // Phase 1 restore still works on another lead
    const p1Lead = "a1000000-0000-4000-8000-000000000066";
    await client.query(
      `insert into public.admission_leads (id, institution_id, lead_number, first_name, last_name, status, deleted_at)
       values ($1,$2,'ISSM-LEAD-2026-000066','Phase1','Lead','NEW', now())`,
      [p1Lead, IDS.instA],
    );
    await client.query(
      `insert into public.admission_deleted_leads (institution_id, lead_id, lead_number, display_name, status_before)
       values ($1,$2,'ISSM-LEAD-2026-000066','Phase1 Lead','NEW')`,
      [IDS.instA, p1Lead],
    );
    const p1Restore = await rpc(
      client,
      IDS.gsa,
      `select public.restore_admission_deleted_lead($1,$2,$3) as result`,
      [p1Lead, "ISSM-LEAD-2026-000066", "p1-restore"],
    );
    if (p1Restore.code === "RESTORED") pass("phase1_restore_regression");
    else fail("phase1_restore_regression", JSON.stringify(p1Restore));

    // Audit events present
    const audits = await adminQuery(
      client,
      `select action, count(*)::int as n from public.audit_logs
       where action in (
         'DELETION_REQUEST_CREATED','DELETION_REQUEST_APPROVED',
         'DELETION_REQUEST_REJECTED','DELETION_REQUEST_CANCELLED'
       ) group by action order by action`,
    );
    const auditMap = Object.fromEntries(audits.map((r) => [r.action, r.n]));
    if (
      (auditMap.DELETION_REQUEST_CREATED ?? 0) >= 1 &&
      (auditMap.DELETION_REQUEST_APPROVED ?? 0) >= 1 &&
      (auditMap.DELETION_REQUEST_REJECTED ?? 0) >= 1 &&
      (auditMap.DELETION_REQUEST_CANCELLED ?? 0) >= 1
    ) {
      pass("audit_events_present");
    } else fail("audit_events_present", JSON.stringify(auditMap));

    // Audit atomicity: force failure by temporarily replacing audit helper
    await client.query(`
      create or replace function public.data_protection_write_deletion_request_audit(
        p_institution_id uuid, p_request_id uuid, p_lead_id uuid, p_action text,
        p_result text, p_correlation_id text, p_reason text, p_actor_role text, p_request_reference text
      ) returns void language plpgsql security definer set search_path = public as $$
      begin
        raise exception 'FORCED_AUDIT_FAILURE';
      end;
      $$;
    `);
    const atomicLead = "a1000000-0000-4000-8000-000000000044";
    await client.query(
      `insert into public.admission_leads (id, institution_id, lead_number, first_name, last_name, status, deleted_at)
       values ($1,$2,'ISSM-LEAD-2026-000044','Atomic','Lead','NEW', now())`,
      [atomicLead, IDS.instA],
    );
    await client.query(
      `insert into public.admission_deleted_leads (institution_id, lead_id, lead_number, display_name, status_before)
       values ($1,$2,'ISSM-LEAD-2026-000044','Atomic Lead','NEW')`,
      [IDS.instA, atomicLead],
    );
    // Re-apply original audit helper from migration is heavy; instead restore from known good definition after test.
    // First recreate request with working audit, then swap audit to fail on approve.
    // Restore working audit for create:
    await client.query(readSql("supabase/migrations/20261015180000_data_protection_deletion_requests.sql").match(
      /create or replace function public\.data_protection_write_deletion_request_audit[\s\S]*?revoke all on function public\.data_protection_write_deletion_request_audit[\s\S]*?;/,
    )?.[0] ?? "select 1");

    const atomicReq = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [atomicLead, "Atomicity check request before forced audit failure.", "client-atomic-create"],
    );

    await client.query(`
      create or replace function public.data_protection_write_deletion_request_audit(
        p_institution_id uuid, p_request_id uuid, p_lead_id uuid, p_action text,
        p_result text, p_correlation_id text, p_reason text, p_actor_role text, p_request_reference text
      ) returns void language plpgsql security definer set search_path = public as $$
      begin
        raise exception 'FORCED_AUDIT_FAILURE';
      end;
      $$;
    `);

    let atomicFailed = false;
    try {
      await rpc(
        client,
        IDS.gsa,
        `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
        [
          atomicReq.id,
          "This approve must roll back when audit fails hard.",
          atomicReq.requestReference,
          "client-atomic-approve",
        ],
      );
    } catch {
      atomicFailed = true;
    }
    const atomicStatus = (
      await adminQuery(
        client,
        `select status from public.data_protection_deletion_requests where id=$1`,
        [atomicReq.id],
      )
    )[0]?.status;
    if (atomicFailed && atomicStatus === "PENDING") pass("audit_failure_rolls_back");
    else fail("audit_failure_rolls_back", JSON.stringify({ atomicFailed, atomicStatus, atomicReq }));

    // Restore audit function from migration file fragment for remaining concurrency tests
    await client.query(readSql("supabase/migrations/20261015180000_data_protection_deletion_requests.sql").match(
      /create or replace function public\.data_protection_write_deletion_request_audit[\s\S]*?revoke all on function public\.data_protection_write_deletion_request_audit[\s\S]*?;/,
    )?.[0] ?? "select 1");

    // --- Concurrency: two approvals ---
    const concLead = "a1000000-0000-4000-8000-000000000033";
    await client.query(
      `insert into public.admission_leads (id, institution_id, lead_number, first_name, last_name, status, deleted_at)
       values ($1,$2,'ISSM-LEAD-2026-000033','Conc','Lead','NEW', now())`,
      [concLead, IDS.instA],
    );
    await client.query(
      `insert into public.admission_deleted_leads (institution_id, lead_id, lead_number, display_name, status_before)
       values ($1,$2,'ISSM-LEAD-2026-000033','Conc Lead','NEW')`,
      [IDS.instA, concLead],
    );
    const concReq = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [concLead, "Concurrency target for dual approval attempt.", "client-conc-create"],
    );

    const c1 = new Client({
      host: "127.0.0.1",
      port: PORT,
      user: "postgres",
      password: "phase2_isolated",
      database: "postgres",
    });
    const c2 = new Client({
      host: "127.0.0.1",
      port: PORT,
      user: "postgres",
      password: "phase2_isolated",
      database: "postgres",
    });
    await c1.connect();
    await c2.connect();

    async function approveConn(conn, clientId) {
      await conn.query("begin");
      await conn.query("set local role authenticated");
      await conn.query(`select set_config('request.jwt.claim.sub', $1, true)`, [IDS.gsa]);
      const { rows } = await conn.query(
        `select public.approve_data_protection_deletion_request($1,$2,$3,$4) as result`,
        [
          concReq.id,
          "Concurrent approval decision reason goes here.",
          concReq.requestReference,
          clientId,
        ],
      );
      await conn.query("commit");
      return rows[0].result;
    }

    const [r1, r2] = await Promise.all([
      approveConn(c1, "conc-approve-a"),
      approveConn(c2, "conc-approve-b"),
    ]);
    const codes = [r1.code, r2.code].sort();
    const approvedCount = [r1, r2].filter((r) => r.code === "APPROVED").length;
    const alreadyOrInvalid = [r1, r2].filter((r) =>
      ["ALREADY_APPROVED", "INVALID_STATE"].includes(r.code),
    ).length;
    if (approvedCount === 1 && alreadyOrInvalid === 1) pass("concurrent_dual_approve");
    else fail("concurrent_dual_approve", JSON.stringify({ codes, r1, r2 }));

    // Concurrent approve/reject on fresh request
    const arLead = "a1000000-0000-4000-8000-000000000022";
    await client.query(
      `insert into public.admission_leads (id, institution_id, lead_number, first_name, last_name, status, deleted_at)
       values ($1,$2,'ISSM-LEAD-2026-000022','AR','Lead','NEW', now())`,
      [arLead, IDS.instA],
    );
    await client.query(
      `insert into public.admission_deleted_leads (institution_id, lead_id, lead_number, display_name, status_before)
       values ($1,$2,'ISSM-LEAD-2026-000022','AR Lead','NEW')`,
      [IDS.instA, arLead],
    );
    const arReq = await rpc(
      client,
      IDS.counsellorA,
      `select public.create_data_protection_deletion_request($1,$2,$3) as result`,
      [arLead, "Concurrency target for approve versus reject.", "client-ar-create"],
    );

    async function rejectConn(conn) {
      await conn.query("begin");
      await conn.query("set local role authenticated");
      await conn.query(`select set_config('request.jwt.claim.sub', $1, true)`, [IDS.gsa]);
      const { rows } = await conn.query(
        `select public.reject_data_protection_deletion_request($1,$2,$3) as result`,
        [arReq.id, "Concurrent rejection decision reason goes here.", "conc-reject-a"],
      );
      await conn.query("commit");
      return rows[0].result;
    }

    const [ar1, ar2] = await Promise.all([
      approveConn(c1, "conc-ar-approve"),
      rejectConn(c2),
    ]);
    const terminal = (
      await adminQuery(
        client,
        `select status from public.data_protection_deletion_requests where id=$1`,
        [arReq.id],
      )
    )[0].status;
    const winners = [ar1, ar2].filter((r) => ["APPROVED", "REJECTED"].includes(r.code));
    if (winners.length === 1 && ["APPROVED", "REJECTED"].includes(terminal)) {
      pass("concurrent_approve_reject");
    } else fail("concurrent_approve_reject", JSON.stringify({ ar1, ar2, terminal }));

    await c1.end();
    await c2.end();

    // Canonical GSA can list
    const list = await rpc(
      client,
      IDS.gsa,
      `select public.list_data_protection_deletion_requests() as result`,
    );
    if (list.code === "OK" && list.viewerIsGlobalSuperAdmin === true && list.total >= 1) {
      pass("gsa_list_requests");
    } else fail("gsa_list_requests", JSON.stringify(list));
  } finally {
    await client.end().catch(() => {});
    await pg.stop().catch(() => {});
  }

  const failed = results.filter((r) => !r.ok);
  console.log("\n==== SUMMARY ====");
  console.log(`total=${results.length} pass=${results.length - failed.length} fail=${failed.length}`);
  if (failed.length) {
    for (const f of failed) console.log(` - ${f.name}: ${f.detail}`);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((error) => {
  console.error("HARNESS_FATAL", error?.stack || error?.message || String(error));
  process.exit(2);
});
