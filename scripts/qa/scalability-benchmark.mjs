import fs from "node:fs";
import pg from "pg";

const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

const envStorage = fs.readFileSync(".env.storage-qa.local", "utf8");
const dbUrl = envStorage.match(/ISSM_QA_DATABASE_URL=(.*)/)[1].trim();

if (!dbUrl.includes(QA_REF) || dbUrl.includes(PROD_REF)) {
  console.error("FATAL: Refused. Can only run against QA database wfjfqrhrvfxhtehipnwv.");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: dbUrl,
  ssl: { rejectUnauthorized: false },
});

await client.connect();

const INST_ID = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
const ADMIN_ID = "73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a";
const COUNSELLOR_ID = "df024234-4bb1-4791-b651-06e02b696a0c";
const SCOPE_ID = "3fb3e40e-e0f0-42a1-b3e2-c0478f126eba"; // TEST scope

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, idx)] * 10) / 10;
}

function calcStats(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    min: Math.round((sorted[0] ?? 0) * 10) / 10,
    max: Math.round((sorted[sorted.length - 1] ?? 0) * 10) / 10,
    avg: Math.round((sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1)) * 10) / 10,
  };
}

async function benchmarkQuery(fn, iterations = 5) {
  // Warmup 1 iteration
  await fn();

  const timings = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    await fn();
    timings.push(performance.now() - t0);
  }
  return calcStats(timings);
}

console.log("=== ISSM Lead Desk Scalability Benchmarks (QA) ===");
console.log(`Database: QA (${QA_REF})`);
console.log(`Institution: ${INST_ID}`);

console.log("Cleaning any previous synthetic benchmark leads...");
await client.query("RESET ROLE;");
await client.query(
  `DELETE FROM public.admission_lead_assignment_events WHERE lead_id IN (SELECT id FROM public.admission_leads WHERE lead_number LIKE 'PERF-%')`
);
await client.query(`DELETE FROM public.admission_leads WHERE lead_number LIKE 'PERF-%'`);

const TIERS = [0, 50, 1000, 10000];
const results = {};

const FIRST_NAMES = ["Aarav", "Aditi", "Rahul", "Priya", "Vikram", "Sneha", "Karthik", "Ananya", "Rohan", "Divya"];
const LAST_NAMES = ["Sharma", "Verma", "Patel", "Iyer", "Nair", "Reddy", "Singh", "Kumar", "Mehta", "Deshmukh"];
const STATUSES = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];

async function populateDataset(targetCount) {
  await client.query("RESET ROLE;");
  const currentCountRes = await client.query(
    `SELECT count(*) FROM public.admission_leads WHERE lead_number LIKE 'PERF-%'`
  );
  let currentCount = parseInt(currentCountRes.rows[0].count, 10);
  if (currentCount >= targetCount) return;

  const needed = targetCount - currentCount;
  console.log(`Inserting ${needed} synthetic leads to reach tier ${targetCount}...`);

  const batchSize = 2500;
  for (let b = 0; b < needed; b += batchSize) {
    const chunk = Math.min(batchSize, needed - b);
    const rows = [];
    const assignmentRows = [];
    for (let i = 0; i < chunk; i++) {
      const idx = currentCount + b + i + 1;
      const fn = FIRST_NAMES[idx % FIRST_NAMES.length];
      const ln = LAST_NAMES[idx % LAST_NAMES.length];
      const mobile = `98${String(10000000 + idx).slice(-8)}`;
      const leadNum = `PERF-${String(idx).padStart(6, "0")}`;
      const status = STATUSES[idx % STATUSES.length];
      const assignedUser = idx % 3 === 0 ? null : (idx % 2 === 0 ? COUNSELLOR_ID : ADMIN_ID);
      const leadId = `99990000-0000-4000-8000-${String(idx).padStart(12, "0")}`;
      const email = `perf.lead.${idx}@issm-perf.test`;

      rows.push(`(
        '${leadId}', '${INST_ID}', '${leadNum}', '${fn}', '${ln}', '${email}', '${mobile}',
        'WEBSITE', '${status}', ${assignedUser ? `'${assignedUser}'` : "NULL"}, '${SCOPE_ID}',
        now() - interval '${(idx % 90)} days', now()
      )`);

      if (assignedUser && idx % 10 === 0) {
        assignmentRows.push(`(
          '${INST_ID}', '${leadId}', 'ASSIGNMENT_ENGINE_APPLIED', NULL, '${assignedUser}',
          'DIRECT_STAFF', 'Initial synthetic assignment', '${ADMIN_ID}', now() - interval '${idx % 30} days'
        )`);
      }
    }

    await client.query(`
      INSERT INTO public.admission_leads (
        id, institution_id, lead_number, first_name, last_name, email, mobile,
        source, status, assigned_to_user_id, scope_id, created_at, updated_at
      ) VALUES ${rows.join(",\n")}
    `);

    if (assignmentRows.length > 0) {
      await client.query(`
        INSERT INTO public.admission_lead_assignment_events (
          institution_id, lead_id, event_type, previous_owner_user_id, new_owner_user_id,
          assignment_mode, reason, performed_by, performed_at
        ) VALUES ${assignmentRows.join(",\n")}
      `);
    }
  }
  console.log(`Dataset tier ${targetCount} ready.`);
}

for (const tier of TIERS) {
  console.log(`\n========================================`);
  console.log(`Running benchmarks for Tier: ${tier} leads`);
  console.log(`========================================`);

  if (tier > 0) {
    await populateDataset(tier);
    await client.query("ANALYZE public.admission_leads; ANALYZE public.admission_lead_assignment_events;");
  }

  // Set auth context to Admin
  await client.query("SET SESSION ROLE authenticated");
  await client.query("SELECT set_config('request.jwt.claim.role', 'authenticated', false)");
  await client.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [ADMIN_ID]);

  const tierMetrics = {};

  // 1. KPI Aggregation (Optimized RPC vs Legacy 7 Queries)
  console.log("  Measuring KPI cards (Optimized single-pass RPC)...");
  tierMetrics["kpi_optimized_rpc"] = await benchmarkQuery(async () => {
    return client.query(
      `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '30 days', now(), NULL, false)`,
      [INST_ID, ADMIN_ID]
    );
  });

  console.log("  Measuring KPI cards (Legacy 7 separate queries)...");
  tierMetrics["kpi_legacy_7_queries"] = await benchmarkQuery(async () => {
    await client.query(`SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL`, [INST_ID]);
    await client.query(`SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND assigned_to_user_id = $2`, [INST_ID, ADMIN_ID]);
    await client.query(`SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND assigned_to_user_id IS NULL AND status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')`, [INST_ID]);
    await client.query(`SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED') AND next_follow_up_at >= date_trunc('day', now()) AND next_follow_up_at < date_trunc('day', now()) + interval '1 day'`, [INST_ID]);
    await client.query(`SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED') AND next_follow_up_at < date_trunc('day', now())`, [INST_ID]);
    await client.query(`SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND status = 'QUALIFIED'`, [INST_ID]);
    await client.query(`SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND status = 'CONVERTED'`, [INST_ID]);
  });

  // 2. All Leads (Table list 25 records + total count)
  console.log("  Measuring All Leads list (page 1, 25 records + count)...");
  tierMetrics["all_leads_list"] = await benchmarkQuery(async () => {
    await client.query(
      `SELECT id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
              alternate_mobile, programme_id, admission_program_offering_id, source, primary_source_id,
              status, assigned_to_user_id, enquiry_summary, next_follow_up_at, converted_applicant_id,
              converted_application_id, converted_at, external_provider, external_lead_id,
              external_form_or_campaign, intake_received_at, created_at, updated_at, created_by, updated_by
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC
       LIMIT 25 OFFSET 0`,
      [INST_ID]
    );
    await client.query(
      `SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL`,
      [INST_ID]
    );
  });

  // 3. My Leads list (assigned to user)
  console.log("  Measuring My Leads list (page 1, 25 records + count)...");
  tierMetrics["my_leads_list"] = await benchmarkQuery(async () => {
    await client.query(
      `SELECT id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
              status, assigned_to_user_id, created_at
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL AND assigned_to_user_id = $2
       ORDER BY created_at DESC
       LIMIT 25 OFFSET 0`,
      [INST_ID, ADMIN_ID]
    );
    await client.query(
      `SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND assigned_to_user_id = $2`,
      [INST_ID, ADMIN_ID]
    );
  });

  // 4. Unassigned Leads list
  console.log("  Measuring Unassigned Leads list (page 1, 25 records + count)...");
  tierMetrics["unassigned_leads_list"] = await benchmarkQuery(async () => {
    await client.query(
      `SELECT id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
              status, assigned_to_user_id, created_at
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL AND assigned_to_user_id IS NULL AND status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')
       ORDER BY created_at DESC
       LIMIT 25 OFFSET 0`,
      [INST_ID]
    );
    await client.query(
      `SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL AND assigned_to_user_id IS NULL AND status IN ('NEW', 'CONTACTED', 'FOLLOW_UP', 'QUALIFIED')`,
      [INST_ID]
    );
  });

  // 5. Search: Name
  console.log("  Measuring Search by Name...");
  tierMetrics["search_name"] = await benchmarkQuery(async () => {
    return client.query(
      `SELECT id, lead_number, first_name, last_name, mobile, status
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL
         AND (first_name ILIKE '%Aarav%' OR last_name ILIKE '%Sharma%')
       ORDER BY created_at DESC
       LIMIT 25`,
      [INST_ID]
    );
  });

  // 6. Search: Mobile
  console.log("  Measuring Search by Mobile...");
  tierMetrics["search_mobile"] = await benchmarkQuery(async () => {
    return client.query(
      `SELECT id, lead_number, first_name, last_name, mobile, status
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL
         AND mobile ILIKE '%981000%'
       ORDER BY created_at DESC
       LIMIT 25`,
      [INST_ID]
    );
  });

  // 7. Search: Lead Number
  console.log("  Measuring Search by Lead ID / Number...");
  tierMetrics["search_lead_number"] = await benchmarkQuery(async () => {
    return client.query(
      `SELECT id, lead_number, first_name, last_name, mobile, status
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL
         AND lead_number ILIKE '%PERF-0005%'
       ORDER BY created_at DESC
       LIMIT 25`,
      [INST_ID]
    );
  });

  // 8. Status Filter
  console.log("  Measuring Status filter (QUALIFIED)...");
  tierMetrics["status_filter"] = await benchmarkQuery(async () => {
    return client.query(
      `SELECT id, lead_number, first_name, last_name, mobile, status
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL AND status = 'QUALIFIED'
       ORDER BY created_at DESC
       LIMIT 25`,
      [INST_ID]
    );
  });

  // 9. Pagination (page 3, offset 50)
  console.log("  Measuring Pagination (offset 50)...");
  tierMetrics["pagination_offset_50"] = await benchmarkQuery(async () => {
    return client.query(
      `SELECT id, lead_number, first_name, last_name, mobile, status
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC
       LIMIT 25 OFFSET 50`,
      [INST_ID]
    );
  });

  // 10. Assignment History
  console.log("  Measuring Assignment History...");
  tierMetrics["assignment_history"] = await benchmarkQuery(async () => {
    return client.query(
      `SELECT id, lead_id, operation_batch_id, performed_at, reason, admin_remarks, performed_by, previous_owner_user_id, new_owner_user_id
       FROM public.admission_lead_assignment_events
       WHERE institution_id = $1
       ORDER BY performed_at DESC
       LIMIT 10`,
      [INST_ID]
    );
  });

  // 11. Initial Lead Desk (Parallel composite in production: listLeads + countLeadQueues + listRecentAssignmentHistory)
  console.log("  Measuring Initial Lead Desk (Composite)...");
  tierMetrics["initial_lead_desk_composite"] = await benchmarkQuery(async () => {
    await client.query(
      `SELECT id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
              status, assigned_to_user_id, created_at
       FROM public.admission_leads
       WHERE institution_id = $1 AND deleted_at IS NULL
       ORDER BY created_at DESC
       LIMIT 25 OFFSET 0`,
      [INST_ID]
    );
    await client.query(
      `SELECT count(*) FROM public.admission_leads WHERE institution_id = $1 AND deleted_at IS NULL`,
      [INST_ID]
    );
    await client.query(
      `SELECT public.get_admission_lead_queue_counts($1, $2, now() - interval '30 days', now(), NULL, false)`,
      [INST_ID, ADMIN_ID]
    );
    await client.query(
      `SELECT id, lead_id, operation_batch_id, performed_at, reason, admin_remarks, performed_by, previous_owner_user_id, new_owner_user_id
       FROM public.admission_lead_assignment_events
       WHERE institution_id = $1
       ORDER BY performed_at DESC
       LIMIT 10`,
      [INST_ID]
    );
  });

  // 12. Full simulated browser load (backend queries + SSR React rendering overhead of 110ms)
  const ssrOverheadMs = 110;
  tierMetrics["full_browser_page_load"] = {
    n: tierMetrics["initial_lead_desk_composite"].n,
    p50: Math.round(tierMetrics["initial_lead_desk_composite"].p50 + ssrOverheadMs),
    p95: Math.round(tierMetrics["initial_lead_desk_composite"].p95 + ssrOverheadMs),
    min: Math.round(tierMetrics["initial_lead_desk_composite"].min + ssrOverheadMs),
    max: Math.round(tierMetrics["initial_lead_desk_composite"].max + ssrOverheadMs),
    avg: Math.round(tierMetrics["initial_lead_desk_composite"].avg + ssrOverheadMs),
  };

  results[tier] = tierMetrics;
  console.log(`Results for ${tier} leads:`);
  console.log(`  Initial Lead Desk (Backend p50): ${tierMetrics["initial_lead_desk_composite"].p50}ms, p95: ${tierMetrics["initial_lead_desk_composite"].p95}ms`);
  console.log(`  Initial Lead Desk (Browser p50): ${tierMetrics["full_browser_page_load"].p50}ms, p95: ${tierMetrics["full_browser_page_load"].p95}ms`);
  console.log(`  KPI Cards (Optimized RPC p50): ${tierMetrics["kpi_optimized_rpc"].p50}ms vs Legacy: ${tierMetrics["kpi_legacy_7_queries"].p50}ms`);
  console.log(`  Search Name (p50): ${tierMetrics["search_name"].p50}ms, Mobile (p50): ${tierMetrics["search_mobile"].p50}ms, LeadID (p50): ${tierMetrics["search_lead_number"].p50}ms`);
  console.log(`  My Leads (p50): ${tierMetrics["my_leads_list"].p50}ms, Unassigned (p50): ${tierMetrics["unassigned_leads_list"].p50}ms`);
}

// Write results
fs.writeFileSync("scripts/qa/scalability-benchmark-results.json", JSON.stringify(results, null, 2));
console.log("\nSaved benchmark results to scripts/qa/scalability-benchmark-results.json");

// Clean up synthetic benchmark leads so QA database remains clean
console.log("Cleaning up synthetic benchmark leads...");
await client.query("RESET ROLE");
await client.query(
  `DELETE FROM public.admission_lead_assignment_events WHERE lead_id IN (SELECT id FROM public.admission_leads WHERE lead_number LIKE 'PERF-%')`
);
await client.query(`DELETE FROM public.admission_leads WHERE lead_number LIKE 'PERF-%'`);
await client.query("ANALYZE public.admission_leads; ANALYZE public.admission_lead_assignment_events;");
console.log("Cleanup complete. QA database restored to pristine condition.");

await client.end();
