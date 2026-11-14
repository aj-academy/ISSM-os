/**
 * Phase 5 — time Assessment correct-data Supabase queries against QA only.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";

function loadEnv(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return map;
}

const env = loadEnv(path.join(ROOT, ".env.local"));
const url = env.NEXT_PUBLIC_SUPABASE_URL || "";
if (!url.includes(QA) || url.includes(PROD)) {
  throw new Error("REFUSED: QA Supabase only.");
}
const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY;
if (!key) throw new Error("REFUSED: service role key missing.");

// Prefer explicit QA institution; otherwise discover the densest institution.
async function rest(pathname, { preferCount = false } = {}) {
  const t0 = Date.now();
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
  };
  if (preferCount) headers.Prefer = "count=exact";
  const res = await fetch(`${url}/rest/v1/${pathname}`, { headers });
  const text = await res.text();
  const ms = Date.now() - t0;
  let rows = [];
  try {
    rows = JSON.parse(text);
  } catch {
    rows = [];
  }
  return {
    ms,
    status: res.status,
    contentRange: res.headers.get("content-range"),
    rows: Array.isArray(rows) ? rows.length : 0,
    bytes: text.length,
  };
}

async function main() {
  const all = await rest("admission_met_attempts?select=id", { preferCount: true });
  console.error(
    `[phase5-timing] all_attempts ms=${all.ms} range=${all.contentRange} rows=${all.rows} bytes=${all.bytes}`,
  );

  let institutionId =
    env.ISSM_QA_INSTITUTION_ID || env.QA_INSTITUTION_ID || env.PERF_QA_INSTITUTION_ID || "";
  if (!institutionId) {
    const sample = await rest(
      "admission_met_attempts?select=institution_id&limit=500",
    );
    const counts = new Map();
    // Can't parse institution from limited select without data — fetch ids.
    const raw = await fetch(
      `${url}/rest/v1/admission_met_attempts?select=institution_id&limit=1000`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    );
    const data = await raw.json();
    for (const row of data ?? []) {
      counts.set(row.institution_id, (counts.get(row.institution_id) || 0) + 1);
    }
    institutionId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    console.error(`[phase5-timing] discovered institution=${institutionId} sample=${sample.rows}`);
  }
  if (!institutionId) throw new Error("No institution id for timing.");

  const inst = `institution_id=eq.${institutionId}`;
  const results = {};
  results.attempts_full = await rest(
    `admission_met_attempts?${inst}&select=id,met_test_id,application_id,status,result,score_verification,score,max_score`,
    { preferCount: true },
  );
  results.attempts_slim = await rest(
    `admission_met_attempts?${inst}&select=id,met_test_id,application_id,status,result,score_verification`,
    { preferCount: true },
  );
  results.attempts_count_only = await rest(
    `admission_met_attempts?${inst}&select=id`,
    { preferCount: true },
  );
  // PostgREST default max rows is often 1000 — check if we're truncated.
  results.attempts_range_0_999 = await rest(
    `admission_met_attempts?${inst}&select=id,met_test_id,application_id,status,result,score_verification&order=id&offset=0&limit=1000`,
  );
  results.attempts_range_1000_1999 = await rest(
    `admission_met_attempts?${inst}&select=id,met_test_id,application_id,status,result,score_verification&order=id&offset=1000&limit=1000`,
  );
  results.questions = await rest(
    `admission_met_questions?${inst}&select=test_id,marks`,
    { preferCount: true },
  );
  results.tests_nav = await rest(
    `admission_met_tests?${inst}&status=neq.ARCHIVED&select=id,code,title,status,duration_minutes,pass_mark,delivery_mode,created_at,updated_at&order=updated_at.desc`,
    { preferCount: true },
  );

  console.log(
    JSON.stringify(
      {
        institutionId,
        qaProjectRef: QA,
        generatedAt: new Date().toISOString(),
        results,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
