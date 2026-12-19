/**
 * Seed Duplicate Inbox rows on QA only (never Production).
 *
 *   CONFIRM_ADMISSIONS_DEMO_SEED=wfjfqrhrvfxhtehipnwv node scripts/seed-admissions-qa-duplicates.mjs
 *   CONFIRM_ADMISSIONS_DEMO_SEED=wfjfqrhrvfxhtehipnwv node scripts/seed-admissions-qa-duplicates.mjs --rows=300
 *
 * Uses DEMO_PERF_5K leads as existing_lead_id targets. Tagged vendor_label DEMO_DUP_QA.
 */

import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  refuseProductionIdentityWrite,
} from "./lib/production-identity-guard.mjs";

const ROOT = process.cwd();
const LEAD_TAG = "DEMO_PERF_5K";
const VENDOR_TAG = "DEMO_DUP_QA";
const DEFAULT_ROWS = 300;

function loadEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function parseRowsArg() {
  const arg = process.argv.find((a) => a.startsWith("--rows="));
  if (!arg) return DEFAULT_ROWS;
  const n = Number(arg.slice("--rows=".length));
  if (!Number.isFinite(n) || n < 1 || n > 2000) {
    throw new Error("--rows must be between 1 and 2000");
  }
  return Math.floor(n);
}

function assertConfirm() {
  if (process.env.CONFIRM_ADMISSIONS_DEMO_SEED !== QA_PROJECT_REF) {
    throw new Error(
      `refused: set CONFIRM_ADMISSIONS_DEMO_SEED=${QA_PROJECT_REF} to acknowledge QA-only duplicate seed.`,
    );
  }
}

function assertQaApiUrl(url) {
  refuseProductionIdentityWrite({ projectRef: url, targets: [url] });
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL invalid");
  }
  if (host.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error("refused: Production API URL");
  }
  if (!host.startsWith(`${QA_PROJECT_REF}.`)) {
    throw new Error(`refused: API URL must target QA ${QA_PROJECT_REF}`);
  }
}

async function main() {
  assertConfirm();
  const rowsWanted = parseRowsArg();
  const qaEnv = {
    ...loadEnvFile(path.join(ROOT, ".env.storage-qa.local")),
    ...loadEnvFile(path.join(ROOT, ".env.qa.local")),
  };
  const url = String(
    process.env.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "",
  ).trim();
  const secret = String(
    process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      qaEnv.SUPABASE_SECRET_KEY ||
      qaEnv.SUPABASE_SERVICE_ROLE_KEY ||
      "",
  ).trim();
  if (!url || !secret) {
    throw new Error("Set SUPABASE_SECRET_KEY in .env.qa.local — QA only");
  }
  assertQaApiUrl(url);

  const { createClient } = await import("@supabase/supabase-js");
  const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { count: existingDup, error: dupCountErr } = await admin
    .from("admission_lead_duplicate_submissions")
    .select("id", { count: "exact", head: true })
    .eq("vendor_label", VENDOR_TAG);
  if (dupCountErr) throw new Error(`dup count failed: ${dupCountErr.code ?? "unknown"}`);

  const already = existingDup ?? 0;
  const toCreate = Math.max(0, rowsWanted - already);
  console.log(
    JSON.stringify({
      mode: "service_role_duplicate_inbox",
      project: QA_PROJECT_REF,
      taggedExisting: already,
      target: rowsWanted,
      willCreate: toCreate,
    }),
  );
  if (toCreate === 0) {
    console.log("ok: QA duplicate inbox already at target");
    return;
  }

  const { data: leads, error: leadErr } = await admin
    .from("admission_leads")
    .select("id, institution_id, first_name, last_name, mobile, email, source")
    .is("deleted_at", null)
    .ilike("enquiry_summary", `${LEAD_TAG}%`)
    .order("created_at", { ascending: false })
    .limit(Math.min(1000, Math.max(toCreate * 2, 100)));
  if (leadErr) throw new Error(`lead lookup failed: ${leadErr.code ?? "unknown"}`);
  if (!leads?.length) {
    throw new Error("no DEMO_PERF_5K leads — run admissions:demo-seed-5k first");
  }

  const types = ["IMPORT", "INTEGRATION", "VENDOR", "OTHER"];
  const statuses = ["AUTO_MATCHED", "NEEDS_REVIEW", "AUTO_MATCHED", "NEEDS_REVIEW"];
  const stamp = Date.now().toString(36);
  let created = 0;
  const BATCH = 50;

  for (let offset = 0; offset < toCreate; offset += BATCH) {
    const size = Math.min(BATCH, toCreate - offset);
    const rows = [];
    for (let i = 0; i < size; i += 1) {
      const n = already + offset + i + 1;
      const lead = leads[n % leads.length];
      rows.push({
        institution_id: lead.institution_id,
        status: statuses[n % statuses.length],
        duplicate_type: types[n % types.length],
        match_reason: "MOBILE_CANONICAL",
        incoming_first_name: lead.first_name ?? "DEMO",
        incoming_last_name: `DUP${String(n).padStart(4, "0")}`,
        incoming_mobile: lead.mobile,
        incoming_email: `demo.dup.${stamp}.${n}@issm.test`,
        source_code: lead.source ?? "OTHER",
        vendor_label: VENDOR_TAG,
        existing_lead_id: lead.id,
        intake_event_id: randomUUID(),
        received_at: new Date(Date.now() - (n % 40) * 86400000).toISOString(),
      });
    }
    const { error: insErr } = await admin.from("admission_lead_duplicate_submissions").insert(rows);
    if (insErr) {
      throw new Error(`insert failed (${insErr.code ?? "unknown"}): ${String(insErr.message ?? "").slice(0, 180)}`);
    }
    created += size;
    console.log(JSON.stringify({ progressCreated: created, targetNew: toCreate }));
  }

  console.log(
    JSON.stringify({
      ok: true,
      created,
      tag: VENDOR_TAG,
      note: "QA only. Cleanup: delete from admission_lead_duplicate_submissions where vendor_label = 'DEMO_DUP_QA'",
    }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "seed failed");
  process.exit(1);
});
