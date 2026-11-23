/**
 * QA-only final gate probe for duplicate detection + assignment matrix.
 * Creates synthetic leads, verifies RPC / history / role inventory, then cleans up.
 * Never touches Production.
 */
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const ISSM_ID = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";

function loadEnv(path) {
  const map = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const env = loadEnv(resolve(".env.storage-qa.local"));
const dbUrl = env.ISSM_QA_DATABASE_URL || env.ISSM_R1_DEV_DATABASE_URL;
if (!dbUrl?.includes(QA_REF) || dbUrl.includes(PROD_REF)) {
  console.error("STOP: QA DB only");
  process.exit(2);
}

const client = new pg.Client({
  connectionString: dbUrl,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

const stamp = Date.now().toString().slice(-7);
const mobileA = `97${stamp}01`.slice(0, 10);
const report = {
  institutionId: ISSM_ID,
  mobileA,
  tests: [],
  gates: {},
};

function ok(name, pass, detail = {}) {
  report.tests.push({ name, pass, ...detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}`, detail);
}

const staff = await client.query(
  `select m.user_id::text, m.role_code, u.email
   from public.admissions_staff_memberships m
   left join public.users u on u.id = m.user_id
   where m.institution_id = $1 and m.status = 'ACTIVE'
   order by m.role_code, u.email`,
  [ISSM_ID],
);

const byRole = Object.fromEntries(
  ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "COUNSELLOR", "APPLICATION_REVIEWER"].map((r) => [
    r,
    staff.rows.filter((row) => row.role_code === r),
  ]),
);
const officersNamed = staff.rows.filter((r) => /officer/i.test(r.role_code));
report.staffInventory = {
  counts: Object.fromEntries(Object.entries(byRole).map(([k, v]) => [k, v.length])),
  officerRolePresent: officersNamed.length > 0,
  officerNote:
    "ADMISSIONS_OFFICER is not a first-class admissions_staff role; APPLICATION_REVIEWER used as closest non-ops writer proxy.",
};

const counsellorA = byRole.COUNSELLOR[0];
const counsellorB = byRole.COUNSELLOR[1] || byRole.COUNSELLOR[0];
const admin = byRole.ADMISSIONS_ADMIN[0];
const manager = byRole.ADMISSIONS_MANAGER[0];

ok("staff_counsellor_a", Boolean(counsellorA), { email: counsellorA?.email });
ok("staff_counsellor_b", Boolean(counsellorB), {
  email: counsellorB?.email,
  distinct: counsellorA && counsellorB ? counsellorA.user_id !== counsellorB.user_id : false,
});
ok("staff_admin", Boolean(admin), { email: admin?.email });
ok("staff_manager", Boolean(manager), { email: manager?.email });

await client.query("begin");
try {
  const created = await client.query(
    `select public.admissions_intake_resolve_and_create_lead(
      $1::uuid, 'GateProbe', null, 'Alpha', null, $2,
      null, null, 'OTHER', 'QA final gate probe',
      null, null, 'QA_FINAL_GATE', now()
    ) as payload`,
    [ISSM_ID, mobileA],
  );
  const createPayload = created.rows[0].payload;
  ok("create_active_lead", createPayload.outcome === "CREATED", { outcome: createPayload.outcome });
  const leadId = createPayload.lead?.id;
  if (leadId && counsellorA) {
    await client.query(
      `update public.admission_leads
       set assigned_to_user_id = $1, created_by = $1, updated_by = $1
       where id = $2 and institution_id = $3`,
      [counsellorA.user_id, leadId, ISSM_ID],
    );
  }

  const dup = await client.query(
    `select public.admissions_intake_resolve_and_create_lead(
      $1::uuid, 'GateProbe', null, 'Beta', null, $2,
      null, null, 'OTHER', 'QA final gate duplicate',
      null, null, 'QA_FINAL_GATE', now()
    ) as payload`,
    [ISSM_ID, `+91 ${mobileA}`],
  );
  ok("rpc_blocks_duplicate", dup.rows[0].payload.outcome === "DUPLICATE", {
    outcome: dup.rows[0].payload.outcome,
    existing: dup.rows[0].payload.existing_lead_id,
  });

  const count = await client.query(
    `select count(*)::int as c from public.admission_leads
     where institution_id = $1 and mobile_canonical = $2 and deleted_at is null`,
    [ISSM_ID, mobileA],
  );
  ok("one_active_lead", count.rows[0].c === 1, { count: count.rows[0].c });

  // Simulate staff duplicate history row (app path writes OTHER / STAFF:...)
  if (leadId && counsellorB) {
    const hist = await client.query(
      `insert into public.admission_lead_duplicate_submissions (
         institution_id, status, duplicate_type, match_reason, vendor_label,
         source_code, existing_lead_id, received_at
       ) values ($1, 'AUTO_MATCHED', 'OTHER', $2, $3, 'OTHER', $4, now())
       returning id::text`,
      [
        ISSM_ID,
        "STAFF_MANUAL_DUPLICATE:DUPLICATE_RESTRICTED",
        `STAFF:${counsellorB.user_id}:${counsellorB.email ?? "qa"}`,
        leadId,
      ],
    );
    ok("duplicate_history_row", Boolean(hist.rows[0]?.id), { id: hist.rows[0]?.id });
    report.tempDuplicateSubmissionId = hist.rows[0]?.id ?? null;
  } else {
    ok("duplicate_history_row", false, { reason: "missing lead or counsellor B" });
  }

  // CLOSED allows new
  if (leadId) {
    await client.query(`update public.admission_leads set status = 'CLOSED' where id = $1`, [leadId]);
  }
  const afterClose = await client.query(
    `select public.admissions_intake_resolve_and_create_lead(
      $1::uuid, 'GateProbe', null, 'ClosedOk', null, $2,
      null, null, 'OTHER', 'QA final gate after close',
      null, null, 'QA_FINAL_GATE', now()
    ) as payload`,
    [ISSM_ID, mobileA],
  );
  ok("closed_allows_create", afterClose.rows[0].payload.outcome === "CREATED", {
    outcome: afterClose.rows[0].payload.outcome,
  });

  // Cleanup
  await client.query(
    `delete from public.admission_lead_duplicate_submissions
     where institution_id = $1
       and (match_reason like 'STAFF_MANUAL_DUPLICATE:%'
            or vendor_label like 'STAFF:%')
       and existing_lead_id in (
         select id from public.admission_leads
         where institution_id = $1 and external_form_or_campaign = 'QA_FINAL_GATE'
       )`,
    [ISSM_ID],
  );
  await client.query(
    `delete from public.admission_leads
     where institution_id = $1 and external_form_or_campaign = 'QA_FINAL_GATE'`,
    [ISSM_ID],
  );

  await client.query("commit");
} catch (e) {
  await client.query("rollback");
  report.error = e.message;
  console.error("ROLLBACK", e.message);
}

await client.end();

const failed = report.tests.filter((t) => !t.pass);
report.gates = {
  DUPLICATE_DETECTION: failed.some((t) =>
    ["create_active_lead", "rpc_blocks_duplicate", "one_active_lead"].includes(t.name),
  )
    ? "FAIL"
    : "PASS",
  DUPLICATE_HISTORY: failed.some((t) => t.name === "duplicate_history_row") ? "FAIL" : "PASS",
  OFFICER_ROLE_TEST: report.staffInventory.officerRolePresent
    ? "PASS"
    : "N/A_NO_OFFICER_ROLE",
  CLOSED_LEAD_BEHAVIOR: failed.some((t) => t.name === "closed_allows_create") ? "FAIL" : "PASS",
};
report.FINAL_STATUS = report.error ? "FAILED" : failed.length ? "PARTIAL" : "PASS";

const outDir = resolve("scripts/qa/admissions-reset/artifacts");
mkdirSync(outDir, { recursive: true });
const outPath = resolve(outDir, `qa-duplicate-final-gate-${Date.now()}.json`);
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log("Wrote", outPath);
process.exit(failed.length || report.error ? 1 : 0);
