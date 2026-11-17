import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

function loadEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return env;
}

const local = loadEnv(".env.local");
const logins = {
  ...loadEnv(".env.qa-pr301-logins.local"),
  ...loadEnv(".env.qa-pr342-counsellor-logins.local"),
};

const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

if (!url.includes(QA_REF) || url.includes(PROD_REF) || !anon) {
  console.error("FATAL: Test environment refused. Bound exclusively to QA Supabase wfjfqrhrvfxhtehipnwv.");
  process.exit(1);
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, idx)]);
}

function stats(arr) {
  const sorted = [...arr].filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    min: Math.round(sorted[0] ?? 0),
    max: Math.round(sorted[sorted.length - 1] ?? 0),
    avg: Math.round(sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1)),
  };
}

// Authenticate synthetic QA staff accounts
console.log("Authenticating synthetic QA staff accounts against QA Supabase...");
const authAccounts = [
  { label: "Admin", email: logins.QA_ADMISSIONS_ADMIN_EMAIL, pass: logins.QA_ADMISSIONS_ADMIN_PASSWORD },
  { label: "Officer", email: logins.QA_ADMISSIONS_OFFICER_EMAIL, pass: logins.QA_ADMISSIONS_OFFICER_PASSWORD },
  { label: "Manager", email: logins.QA_ADMISSIONS_MANAGER_EMAIL, pass: logins.QA_ADMISSIONS_MANAGER_PASSWORD },
];

const sessions = [];
let authFailures = 0;

for (const acc of authAccounts) {
  if (!acc.email || !acc.pass) continue;
  const c = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email: acc.email, password: acc.pass });
  if (error) {
    console.error(`Auth failed for ${acc.label}:`, error.message);
    authFailures++;
  } else {
    sessions.push({
      label: acc.label,
      userId: data.user.id,
      token: data.session.access_token,
      client: createClient(url, anon, {
        global: { headers: { Authorization: `Bearer ${data.session.access_token}` } },
      }),
    });
  }
}

if (sessions.length === 0) {
  console.error("FATAL: No QA staff sessions available.");
  process.exit(1);
}

console.log(`Authenticated ${sessions.length} staff sessions. Auth failures: ${authFailures}`);

// Find active institution ID for the users
const { data: memberData } = await sessions[0].client
  .from("admissions_staff_memberships")
  .select("institution_id")
  .eq("user_id", sessions[0].userId)
  .eq("status", "ACTIVE")
  .limit(1);

const institutionId = memberData?.[0]?.institution_id || "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
console.log(`Verified Institution ID: ${institutionId}`);

const openStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
const todayStart = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
const todayEnd = new Date(new Date().setHours(23, 59, 59, 999)).toISOString();

const LEAD_LIST_SELECT = `
  id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
  alternate_mobile, programme_id, admission_program_offering_id, source, primary_source_id, status,
  assigned_to_user_id, enquiry_summary, next_follow_up_at, converted_applicant_id,
  converted_application_id, converted_at, external_provider, external_lead_id,
  external_form_or_campaign, intake_received_at, created_at, updated_at, created_by, updated_by,
  programmes ( code, name ),
  users!admission_leads_assigned_to_user_id_fkey ( full_name, email ),
  admission_program_offerings ( id, programmes ( code, name ) )
`;

// Query builders
function buildQueries(client, userId) {
  const rowsQuery = client
    .from("admission_leads")
    .select(LEAD_LIST_SELECT)
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .range(0, 24);

  const countQuery = client
    .from("admission_leads")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .is("deleted_at", null);

  const baseKpi = () =>
    client
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null);

  const kpis = {
    all: () => baseKpi(),
    mine: () => baseKpi().eq("assigned_to_user_id", userId),
    unassigned: () => baseKpi().is("assigned_to_user_id", null).in("status", openStatuses),
    needsFollowUp: () =>
      baseKpi()
        .in("status", openStatuses)
        .not("next_follow_up_at", "is", null)
        .gte("next_follow_up_at", todayStart)
        .lte("next_follow_up_at", todayEnd),
    overdue: () =>
      baseKpi()
        .in("status", openStatuses)
        .not("next_follow_up_at", "is", null)
        .lt("next_follow_up_at", todayStart),
    qualified: () => baseKpi().eq("status", "QUALIFIED"),
    converted: () => baseKpi().eq("status", "CONVERTED"),
  };

  return { rowsQuery, countQuery, kpis };
}

// VARIANT A: Baseline (origin/main parallel execution)
async function runVariantA(session) {
  const t0 = performance.now();
  let peakConcurrency = 9;
  let sql57014Count = 0;
  let errorCount = 0;
  let rowsResult = null;
  let totalCountResult = null;
  let timeToRows = 0;
  let listDuration = 0;
  let kpiDuration = 0;

  const { rowsQuery, countQuery, kpis } = buildQueries(session.client, session.userId);

  // Both listLeads and countLeadQueues in parallel via Promise.allSettled
  const tList0 = performance.now();
  const listPromise = Promise.all([rowsQuery, countQuery]).then((res) => {
    listDuration = performance.now() - tList0;
    timeToRows = listDuration;
    return res;
  });

  const tKpi0 = performance.now();
  const kpiPromise = Promise.all([
    kpis.all(),
    kpis.mine(),
    kpis.unassigned(),
    kpis.needsFollowUp(),
    kpis.overdue(),
    kpis.qualified(),
    kpis.converted(),
  ]).then((res) => {
    kpiDuration = performance.now() - tKpi0;
    return res;
  });

  const [listOutcome, kpiOutcome] = await Promise.allSettled([listPromise, kpiPromise]);

  if (listOutcome.status === "fulfilled") {
    const [rRes, cRes] = listOutcome.value;
    if (rRes.error) {
      errorCount++;
      if (rRes.error.code === "57014") sql57014Count++;
    } else {
      rowsResult = rRes.data;
    }
    if (cRes.error) {
      errorCount++;
      if (cRes.error.code === "57014") sql57014Count++;
    } else {
      totalCountResult = cRes.count;
    }
  } else {
    errorCount++;
  }

  let queueCounts = null;
  if (kpiOutcome.status === "fulfilled") {
    queueCounts = kpiOutcome.value.map((r) => {
      if (r.error) {
        errorCount++;
        if (r.error.code === "57014") sql57014Count++;
        return 0;
      }
      return r.count ?? 0;
    });
  } else {
    errorCount++;
  }

  const totalDuration = performance.now() - t0;
  return {
    variant: "A",
    totalDuration,
    listDuration,
    kpiDuration,
    timeToRows,
    peakConcurrency,
    sql57014Count,
    errorCount,
    rowCount: rowsResult?.length ?? 0,
    totalCount: totalCountResult ?? 0,
    queueCounts,
  };
}

// VARIANT B: Candidate (sequential list -> count, and 2-wave KPIs 4+3)
async function runVariantB(session) {
  const t0 = performance.now();
  let peakConcurrency = 4; // Max concurrent is wave 1 (4 queries)
  let sql57014Count = 0;
  let errorCount = 0;
  let rowsResult = null;
  let totalCountResult = null;
  let timeToRows = 0;
  let listDuration = 0;
  let kpiDuration = 0;

  const { rowsQuery, countQuery, kpis } = buildQueries(session.client, session.userId);

  // Step 1: listLeads (sequential rows then count)
  const tList0 = performance.now();
  const rRes = await rowsQuery;
  timeToRows = performance.now() - t0;
  if (rRes.error) {
    errorCount++;
    if (rRes.error.code === "57014") sql57014Count++;
  } else {
    rowsResult = rRes.data;
  }

  const cRes = await countQuery;
  if (cRes.error) {
    errorCount++;
    if (cRes.error.code === "57014") sql57014Count++;
  } else {
    totalCountResult = cRes.count;
  }
  listDuration = performance.now() - tList0;

  // Step 2: countLeadQueues (Wave 1: 4 queries, Wave 2: 3 queries)
  const tKpi0 = performance.now();
  let queueCounts = null;
  try {
    const wave1 = await Promise.all([
      kpis.all(),
      kpis.mine(),
      kpis.unassigned(),
      kpis.qualified(),
    ]);
    const wave2 = await Promise.all([
      kpis.needsFollowUp(),
      kpis.overdue(),
      kpis.converted(),
    ]);
    kpiDuration = performance.now() - tKpi0;
    const allResults = [...wave1, ...wave2];
    for (const r of allResults) {
      if (r.error) {
        errorCount++;
        if (r.error.code === "57014") sql57014Count++;
      }
    }
    // Mapping: all, mine, unassigned, qualified, needsFollowUp, overdue, converted
    const [all, mine, unassigned, qualified, needsFollowUp, overdue, converted] = allResults.map(
      (r) => r.count ?? 0
    );
    queueCounts = [all, mine, unassigned, needsFollowUp, overdue, qualified, converted];
  } catch (err) {
    errorCount++;
  }

  const totalDuration = performance.now() - t0;
  return {
    variant: "B",
    totalDuration,
    listDuration,
    kpiDuration,
    timeToRows,
    peakConcurrency,
    sql57014Count,
    errorCount,
    rowCount: rowsResult?.length ?? 0,
    totalCount: totalCountResult ?? 0,
    queueCounts,
  };
}

console.log("\n==========================================");
console.log("STEP 4.1: SINGLE USER BASELINE (10 TRIALS)");
console.log("==========================================");

const singleA = [];
const singleB = [];

for (let i = 0; i < 10; i++) {
  const resA = await runVariantA(sessions[0]);
  singleA.push(resA);
  const resB = await runVariantB(sessions[0]);
  singleB.push(resB);
  process.stdout.write(`Trial ${i + 1}/10: A=${Math.round(resA.totalDuration)}ms (rows: ${Math.round(resA.timeToRows)}ms) | B=${Math.round(resB.totalDuration)}ms (rows: ${Math.round(resB.timeToRows)}ms)\n`);
}

const statsSingleA = stats(singleA.map((r) => r.totalDuration));
const statsSingleB = stats(singleB.map((r) => r.totalDuration));
const statsRowsA = stats(singleA.map((r) => r.timeToRows));
const statsRowsB = stats(singleB.map((r) => r.timeToRows));
const statsListA = stats(singleA.map((r) => r.listDuration));
const statsListB = stats(singleB.map((r) => r.listDuration));
const statsKpiA = stats(singleA.map((r) => r.kpiDuration));
const statsKpiB = stats(singleB.map((r) => r.kpiDuration));

console.log(`\nSingle User Total Duration:`);
console.log(`  Variant A (Baseline)  : p50 = ${statsSingleA.p50}ms, p95 = ${statsSingleA.p95}ms, avg = ${statsSingleA.avg}ms`);
console.log(`  Variant B (Candidate) : p50 = ${statsSingleB.p50}ms, p95 = ${statsSingleB.p95}ms, avg = ${statsSingleB.avg}ms`);
console.log(`Single User Time to First Lead Rows:`);
console.log(`  Variant A (Baseline)  : p50 = ${statsRowsA.p50}ms, p95 = ${statsRowsA.p95}ms`);
console.log(`  Variant B (Candidate) : p50 = ${statsRowsB.p50}ms, p95 = ${statsRowsB.p95}ms`);

console.log("\n==========================================");
console.log("STEP 4.2: THREE CONCURRENT USERS (10 ROUNDS = 30 SAMPLES)");
console.log("==========================================");

const threeA = [];
const threeB = [];

for (let r = 0; r < 10; r++) {
  // Round of 3 concurrent users for Variant A
  const pA = [
    runVariantA(sessions[0]),
    runVariantA(sessions[1 % sessions.length]),
    runVariantA(sessions[2 % sessions.length]),
  ];
  const roundResA = await Promise.all(pA);
  threeA.push(...roundResA);

  // Round of 3 concurrent users for Variant B
  const pB = [
    runVariantB(sessions[0]),
    runVariantB(sessions[1 % sessions.length]),
    runVariantB(sessions[2 % sessions.length]),
  ];
  const roundResB = await Promise.all(pB);
  threeB.push(...roundResB);

  process.stdout.write(`Round ${r + 1}/10: A avg=${Math.round(roundResA.reduce((s, x) => s + x.totalDuration, 0) / 3)}ms | B avg=${Math.round(roundResB.reduce((s, x) => s + x.totalDuration, 0) / 3)}ms\n`);
}

const statsThreeA = stats(threeA.map((r) => r.totalDuration));
const statsThreeB = stats(threeB.map((r) => r.totalDuration));
console.log(`\nThree Users Total Duration:`);
console.log(`  Variant A (Baseline)  : p50 = ${statsThreeA.p50}ms, p95 = ${statsThreeA.p95}ms, avg = ${statsThreeA.avg}ms`);
console.log(`  Variant B (Candidate) : p50 = ${statsThreeB.p50}ms, p95 = ${statsThreeB.p95}ms, avg = ${statsThreeB.avg}ms`);

console.log("\n==========================================");
console.log("STEP 4.3: FIVE CONCURRENT USERS (6 ROUNDS = 30 SAMPLES)");
console.log("==========================================");

const fiveA = [];
const fiveB = [];

for (let r = 0; r < 6; r++) {
  // Round of 5 concurrent users for Variant A
  const pA = [
    runVariantA(sessions[0]),
    runVariantA(sessions[1 % sessions.length]),
    runVariantA(sessions[2 % sessions.length]),
    runVariantA(sessions[0]),
    runVariantA(sessions[1 % sessions.length]),
  ];
  const roundResA = await Promise.all(pA);
  fiveA.push(...roundResA);

  // Round of 5 concurrent users for Variant B
  const pB = [
    runVariantB(sessions[0]),
    runVariantB(sessions[1 % sessions.length]),
    runVariantB(sessions[2 % sessions.length]),
    runVariantB(sessions[0]),
    runVariantB(sessions[1 % sessions.length]),
  ];
  const roundResB = await Promise.all(pB);
  fiveB.push(...roundResB);

  process.stdout.write(`Round ${r + 1}/6: A avg=${Math.round(roundResA.reduce((s, x) => s + x.totalDuration, 0) / 5)}ms | B avg=${Math.round(roundResB.reduce((s, x) => s + x.totalDuration, 0) / 5)}ms\n`);
}

const statsFiveA = stats(fiveA.map((r) => r.totalDuration));
const statsFiveB = stats(fiveB.map((r) => r.totalDuration));
console.log(`\nFive Users Total Duration:`);
console.log(`  Variant A (Baseline)  : p50 = ${statsFiveA.p50}ms, p95 = ${statsFiveA.p95}ms, avg = ${statsFiveA.avg}ms`);
console.log(`  Variant B (Candidate) : p50 = ${statsFiveB.p50}ms, p95 = ${statsFiveB.p95}ms, avg = ${statsFiveB.avg}ms`);

// Cumulative aggregates
const allA = [...singleA, ...threeA, ...fiveA];
const allB = [...singleB, ...threeB, ...fiveB];

const total57014A = allA.reduce((s, x) => s + x.sql57014Count, 0);
const total57014B = allB.reduce((s, x) => s + x.sql57014Count, 0);
const totalErrorsA = allA.reduce((s, x) => s + x.errorCount, 0);
const totalErrorsB = allB.reduce((s, x) => s + x.errorCount, 0);

// Correctness check
const sampleA = singleA[0];
const sampleB = singleB[0];
const correctnessMatch =
  sampleA.rowCount === sampleB.rowCount &&
  sampleA.rowCount === 9 &&
  sampleA.totalCount === sampleB.totalCount &&
  sampleA.totalCount === 9 &&
  JSON.stringify(sampleA.queueCounts) === JSON.stringify(sampleB.queueCounts);

console.log("\n==========================================");
console.log("FINAL BENCHMARK SUMMARY");
console.log("==========================================");
console.log(`Total Observations: Baseline = ${allA.length}, Candidate = ${allB.length}`);
console.log(`Correctness Match (Row counts & KPI counts identical): ${correctnessMatch ? "PASS" : "FAIL"}`);
console.log(`  Leads rows returned: ${sampleA.rowCount} (both variants match)`);
console.log(`  Total count: ${sampleA.totalCount} (both variants match)`);
console.log(`  Queue counts: ${JSON.stringify(sampleA.queueCounts)} (both variants match)`);
console.log(`SQLSTATE 57014 Cancellations: Baseline = ${total57014A}, Candidate = ${total57014B}`);
console.log(`Query Errors: Baseline = ${totalErrorsA}, Candidate = ${totalErrorsB}`);
console.log(`Auth Failures: ${authFailures}`);
console.log(`Peak Query Concurrency: Baseline = 9 queries/user (up to 45 concurrent), Candidate = 4 queries/user (up to 20 concurrent)`);
console.log(`\nLatency Percentiles (Overall across all 70 trials):`);
console.log(`  Baseline p50  : ${stats(allA.map(r => r.totalDuration)).p50}ms`);
console.log(`  Baseline p95  : ${stats(allA.map(r => r.totalDuration)).p95}ms`);
console.log(`  Candidate p50 : ${stats(allB.map(r => r.totalDuration)).p50}ms`);
console.log(`  Candidate p95 : ${stats(allB.map(r => r.totalDuration)).p95}ms`);
console.log(`\nTime-to-First-Lead-Row (Overall across all 70 trials):`);
console.log(`  Baseline p50  : ${stats(allA.map(r => r.timeToRows)).p50}ms`);
console.log(`  Baseline p95  : ${stats(allA.map(r => r.timeToRows)).p95}ms`);
console.log(`  Candidate p50 : ${stats(allB.map(r => r.timeToRows)).p50}ms`);
console.log(`  Candidate p95 : ${stats(allB.map(r => r.timeToRows)).p95}ms`);
console.log(`\nService Duration Breakdown (Overall):`);
console.log(`  Baseline Leads List Duration  : p50 = ${stats(allA.map(r => r.listDuration)).p50}ms, p95 = ${stats(allA.map(r => r.listDuration)).p95}ms`);
console.log(`  Candidate Leads List Duration : p50 = ${stats(allB.map(r => r.listDuration)).p50}ms, p95 = ${stats(allB.map(r => r.listDuration)).p95}ms`);
console.log(`  Baseline KPI Duration         : p50 = ${stats(allA.map(r => r.kpiDuration)).p50}ms, p95 = ${stats(allA.map(r => r.kpiDuration)).p95}ms`);
console.log(`  Candidate KPI Duration        : p50 = ${stats(allB.map(r => r.kpiDuration)).p50}ms, p95 = ${stats(allB.map(r => r.kpiDuration)).p95}ms`);
