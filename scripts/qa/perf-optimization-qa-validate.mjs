/**
 * QA-only before/after validation for the Production hotspot optimization package.
 * Uses QA database RLS impersonation so stale staff passwords are not required.
 * Refuses Production refs and never prints secrets, emails, or tokens.
 *
 *   node scripts/qa/perf-optimization-qa-validate.mjs --phase=before
 *   node scripts/qa/perf-optimization-qa-validate.mjs --phase=after
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";

const USERS = {
  admissionsAdmin: "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a",
  counsellor: "ba35f1d7-defa-4d18-ba1c-e5295a1fdcf0",
  academicsAdminSingle: "d802b7e3-a63e-480a-b5db-e98765f12b98",
  academicsAdminDual: "d9869427-a3be-4bd9-8d75-e02e11ce2c3a",
};

function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((value) => value.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function parseEnvFile(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function refuse(message) {
  console.error(`BLOCKED: ${message}`);
  process.exit(2);
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, idx)]);
}

function stats(values) {
  const sorted = [...values].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  return {
    n: sorted.length,
    min: Math.round(sorted[0] ?? 0),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: Math.round(sorted[sorted.length - 1] ?? 0),
    avg: Math.round(sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1)),
  };
}

const phase = String(arg("phase", "before"));
const qaEnv = parseEnvFile(path.join(ROOT, ".env.storage-qa.local"));
const db = qaEnv.ISSM_QA_DATABASE_URL || "";
if (!db.includes(QA) || db.includes(PROD)) refuse("QA database URL missing");

const client = new pg.Client({ connectionString: db, ssl: { rejectUnauthorized: false } });
await client.connect();

async function asUser(userId, fn) {
  await client.query("begin");
  try {
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    await client.query("set local role authenticated");
    const started = Date.now();
    const result = await fn();
    return { ms: Date.now() - started, result };
  } finally {
    await client.query("rollback");
  }
}

async function sample(userId, times, fn) {
  const values = [];
  let last = null;
  for (let i = 0; i < times; i += 1) {
    const timed = await asUser(userId, fn);
    values.push(timed.ms);
    last = timed.result;
  }
  return { stats: stats(values), result: last };
}

const unreadOrSql = `
  select count(*)::int as n
  from public.notifications
  where user_id = auth.uid()
    and read_at is null
    and (expires_at is null or expires_at > now())
`;
const unreadSplitSql = `
  select (
    (select count(*) from public.notifications
      where user_id = auth.uid() and read_at is null and expires_at is null)
    +
    (select count(*) from public.notifications
      where user_id = auth.uid() and read_at is null and expires_at > now())
  )::int as n
`;

const leadSelect = `
  id, status, source, primary_source_id, assigned_to_user_id, programme_id,
  admission_program_offering_id, created_at, converted_application_id, next_follow_up_at
`;

async function commandCenterOffset() {
  const rows = [];
  for (let offset = 0; offset < 20000; offset += 500) {
    const page = await client.query(
      `select ${leadSelect}
         from public.admission_leads
        where deleted_at is null
        order by created_at desc, id desc
        offset $1 limit 500`,
      [offset],
    );
    rows.push(...page.rows);
    if (page.rows.length < 500) break;
  }
  return rows;
}

async function commandCenterRpc() {
  const rows = [];
  let afterCreated = null;
  let afterId = null;
  for (let page = 0; page < 50; page += 1) {
    const res = await client.query(
      `select public.command_center_list_filtered_leads(
         null, null, null, null, null, null, false, null, null, null, false, 2000, $1, $2
       ) as payload`,
      [afterCreated, afterId],
    );
    const payload = res.rows[0].payload;
    const batch = Array.isArray(payload) ? payload : [];
    rows.push(...batch);
    if (batch.length < 2000) break;
    const last = batch[batch.length - 1];
    afterCreated = last.created_at;
    afterId = last.id;
  }
  return rows;
}

async function followupLegacy(scope) {
  const mine = scope === "MY" ? "and lead_row.assigned_to_user_id = auth.uid()" : "";
  const sql = `
    select
      count(*) filter (
        where followup.status = 'OPEN' and followup.due_at is not null
          and followup.due_at >= date_trunc('day', timezone('utc', now())) at time zone 'utc'
          and followup.due_at <= (date_trunc('day', timezone('utc', now())) at time zone 'utc') + interval '1 day' - interval '1 millisecond'
      )::int as today,
      count(*) filter (
        where followup.status = 'OPEN' and followup.due_at is not null and followup.due_at < now()
      )::int as overdue,
      count(*) filter (
        where followup.status = 'OPEN' and followup.due_at is not null
          and followup.due_at > (date_trunc('day', timezone('utc', now())) at time zone 'utc') + interval '1 day' - interval '1 millisecond'
      )::int as upcoming,
      count(*) filter (where followup.status = 'COMPLETED')::int as completed
    from public.admission_lead_followups followup
    join public.admission_leads lead_row
      on lead_row.id = followup.lead_id
     and lead_row.institution_id = followup.institution_id
    where lead_row.deleted_at is null
      ${mine}
  `;
  const res = await client.query(sql);
  return {
    TODAY: res.rows[0].today,
    OVERDUE: res.rows[0].overdue,
    UPCOMING: res.rows[0].upcoming,
    COMPLETED: res.rows[0].completed,
  };
}

async function followupRpc(scope) {
  const res = await client.query(
    `select public.admissions_count_followup_work_queue_buckets($1, null, null, now(), null, null, null) as payload`,
    [scope],
  );
  const payload = res.rows[0].payload;
  return {
    TODAY: Number(payload.TODAY ?? 0),
    OVERDUE: Number(payload.OVERDUE ?? 0),
    UPCOMING: Number(payload.UPCOMING ?? 0),
    COMPLETED: Number(payload.COMPLETED ?? 0),
  };
}

const hottest = await client.query(`
  select user_id, count(*)::int as unread
  from public.notifications
  where read_at is null
  group by user_id
  order by unread desc
  limit 1
`);
const hottestUser = hottest.rows[0]?.user_id ?? USERS.admissionsAdmin;

const report = {
  phase,
  qaProject: QA,
  hottestUnread: hottest.rows[0]?.unread ?? 0,
};

try {
  report.notifications = {
    or: await sample(hottestUser, 5, async () => (await client.query(unreadOrSql)).rows[0].n),
    split: await sample(hottestUser, 5, async () => (await client.query(unreadSplitSql)).rows[0].n),
  };
  report.notifications.countsMatch = report.notifications.or.result === report.notifications.split.result;
  if (phase === "after") {
    report.notifications.rpc = await sample(hottestUser, 5, async () => {
      const res = await client.query(`select public.notifications_count_own_unread(null, null, now()) as n`);
      return Number(res.rows[0].n ?? 0);
    });
    report.notifications.countsMatch =
      report.notifications.countsMatch &&
      report.notifications.rpc.result === report.notifications.split.result;
  }

  const offset = await asUser(USERS.admissionsAdmin, commandCenterOffset);
  report.commandCenter = {
    offsetMs: offset.ms,
    offsetRows: offset.result.length,
  };
  if (phase === "after") {
    const rpc = await asUser(USERS.admissionsAdmin, commandCenterRpc);
    const offsetIds = new Set(offset.result.map((row) => row.id));
    const rpcIds = rpc.result.map((row) => row.id);
    report.commandCenter.rpcMs = rpc.ms;
    report.commandCenter.rpcRows = rpc.result.length;
    report.commandCenter.idsMatch =
      rpcIds.length === offsetIds.size && rpcIds.every((id) => offsetIds.has(id));
    const filteredOffset = await asUser(USERS.admissionsAdmin, async () => {
      const rows = [];
      for (let from = 0; from < 20000; from += 500) {
        const page = await client.query(
          `select ${leadSelect}
             from public.admission_leads
            where deleted_at is null
              and source = 'WEBSITE'
            order by created_at desc, id desc
            offset $1 limit 500`,
          [from],
        );
        rows.push(...page.rows);
        if (page.rows.length < 500) break;
      }
      return rows.map((row) => row.id).sort();
    });
    const filteredRpc = await asUser(USERS.admissionsAdmin, async () => {
      const res = await client.query(
        `select public.command_center_list_filtered_leads(
           null, null, null, array['WEBSITE']::text[], null, null, false, null, null, null, false, 2000, null, null
         ) as payload`,
      );
      const first = Array.isArray(res.rows[0].payload) ? res.rows[0].payload : [];
      const rows = [...first];
      let afterCreated = first.length ? first[first.length - 1].created_at : null;
      let afterId = first.length ? first[first.length - 1].id : null;
      while (first.length === 2000 || (rows.length > 0 && rows.length % 2000 === 0 && afterId)) {
        if (rows.length < 2000) break;
        const next = await client.query(
          `select public.command_center_list_filtered_leads(
             null, null, null, array['WEBSITE']::text[], null, null, false, null, null, null, false, 2000, $1, $2
           ) as payload`,
          [afterCreated, afterId],
        );
        const batch = Array.isArray(next.rows[0].payload) ? next.rows[0].payload : [];
        if (!batch.length) break;
        rows.push(...batch);
        afterCreated = batch[batch.length - 1].created_at;
        afterId = batch[batch.length - 1].id;
        if (batch.length < 2000) break;
      }
      return rows.map((row) => row.id).sort();
    });
    report.commandCenter.websiteFilterMatch =
      JSON.stringify(filteredOffset.result) === JSON.stringify(filteredRpc.result);
    report.commandCenter.websiteFilterRows = filteredRpc.result.length;
  }

  const counsellorVisible = await asUser(USERS.counsellor, async () => {
    const res = await client.query(`select count(*)::int as n from public.admission_leads where deleted_at is null`);
    return res.rows[0].n;
  });
  report.commandCenter.counsellorVisibleLeads = counsellorVisible.result;

  report.followups = {
    adminLegacyMy: (await asUser(USERS.admissionsAdmin, () => followupLegacy("MY"))).result,
    adminLegacyTeam: (await asUser(USERS.admissionsAdmin, () => followupLegacy("TEAM"))).result,
    counsellorLegacyMy: (await asUser(USERS.counsellor, () => followupLegacy("MY"))).result,
  };
  const adminLegacyMyTimed = await asUser(USERS.admissionsAdmin, () => followupLegacy("MY"));
  const adminLegacyTeamTimed = await asUser(USERS.admissionsAdmin, () => followupLegacy("TEAM"));
  report.followups.adminLegacyMyMs = adminLegacyMyTimed.ms;
  report.followups.adminLegacyTeamMs = adminLegacyTeamTimed.ms;
  if (phase === "after") {
    const adminRpcMy = await asUser(USERS.admissionsAdmin, () => followupRpc("MY"));
    const adminRpcTeam = await asUser(USERS.admissionsAdmin, () => followupRpc("TEAM"));
    const counsellorRpcMy = await asUser(USERS.counsellor, () => followupRpc("MY"));
    report.followups.adminRpcMy = adminRpcMy.result;
    report.followups.adminRpcTeam = adminRpcTeam.result;
    report.followups.counsellorRpcMy = counsellorRpcMy.result;
    report.followups.adminRpcMyMs = adminRpcMy.ms;
    report.followups.adminRpcTeamMs = adminRpcTeam.ms;
    report.followups.myMatch =
      JSON.stringify(adminRpcMy.result) === JSON.stringify(report.followups.adminLegacyMy);
    report.followups.teamMatch =
      JSON.stringify(adminRpcTeam.result) === JSON.stringify(report.followups.adminLegacyTeam);
    report.followups.counsellorMyMatch =
      JSON.stringify(counsellorRpcMy.result) === JSON.stringify(report.followups.counsellorLegacyMy);
    let counsellorTeamForbidden = false;
    try {
      await asUser(USERS.counsellor, () => followupRpc("TEAM"));
    } catch (error) {
      counsellorTeamForbidden = /42501|permission|team work|FORBIDDEN/i.test(String(error.message ?? error));
    }
    report.followups.counsellorTeamForbidden = counsellorTeamForbidden;
  }

  const facultySingle = await asUser(USERS.academicsAdminSingle, async () => {
    const res = await client.query(`select id from public.faculty_profiles order by id`);
    return res.rows.map((row) => row.id);
  });
  const facultyDual = await asUser(USERS.academicsAdminDual, async () => {
    const res = await client.query(`select id from public.faculty_profiles order by id`);
    return res.rows.map((row) => row.id);
  });
  const students = await client.query(`select count(*)::int as n from public.student_profiles`);
  const facultyTotal = await client.query(`select count(*)::int as n from public.faculty_profiles`);
  report.academics = {
    studentProfiles: students.rows[0].n,
    facultyProfiles: facultyTotal.rows[0].n,
    singleCampusAdminFacultyRows: facultySingle.result.length,
    dualCampusAdminFacultyRows: facultyDual.result.length,
    singleCampusMs: facultySingle.ms,
    dualCampusMs: facultyDual.ms,
    dualSeesAtLeastSingle: facultyDual.result.length >= facultySingle.result.length,
    singleIds: facultySingle.result,
    dualIds: facultyDual.result,
  };

  let feeOldFailed = false;
  let feeOldCode = null;
  try {
    await asUser(USERS.admissionsAdmin, async () => {
      await client.query(
        `select id, application_id, status, scheduled_at, discussed_at, next_action_notes, updated_at, created_at
           from public.admission_fee_discussions limit 1`,
      );
    });
  } catch (error) {
    feeOldFailed = true;
    feeOldCode = error.code ?? error.message;
  }
  const feeFixed = await asUser(USERS.admissionsAdmin, async () => {
    const res = await client.query(
      `select id, application_id, status, scheduled_at, discussed_at, updated_at, created_at
         from public.admission_fee_discussions limit 1`,
    );
    return res.rowCount;
  });
  report.feeDiscussion = {
    oldSelectFailed: feeOldFailed,
    oldSelectCode: feeOldCode,
    fixedSelectOk: true,
    sampleRows: feeFixed.result,
  };

  await client.query("begin");
  await client.query("set local role anon");
  let anonLeadDenied = false;
  let anonNotificationDenied = false;
  try {
    await client.query("select id from public.admission_leads limit 1");
  } catch {
    anonLeadDenied = true;
  }
  try {
    await client.query("select id from public.notifications limit 1");
  } catch {
    anonNotificationDenied = true;
  }
  await client.query("rollback");
  const grants = await client.query(`
    select count(*)::int as n
    from information_schema.role_table_grants
    where grantee = 'anon' and table_schema = 'public'
  `);
  report.security = {
    anonLeadDenied,
    anonNotificationDenied,
    anonPublicTableGrants: grants.rows[0].n,
  };

  const out = structuredClone(report);
  delete out.academics.singleIds;
  delete out.academics.dualIds;
  const snapshotPath = path.join(ROOT, `.tmp-qa-perf-${phase}.json`);
  fs.writeFileSync(snapshotPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  await client.end();
}
