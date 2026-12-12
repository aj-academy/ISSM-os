/**
 * Read-only QA probe for P0 multi-device auth + Admissions timeout fix.
 * Target: wfjfqrhrvfxhtehipnwv only. Refuses Production.
 *
 * Usage:
 *   node scripts/qa/p0-multidevice-auth-perf-probe-qa.mjs
 *
 * Requires .env.local with NEXT_PUBLIC_SUPABASE_URL (QA) + SUPABASE_SECRET_KEY.
 * Optional: ISSM_QA_DATABASE_URL for EXPLAIN / migration DDL verification.
 * Does NOT apply migrations, mutate sessions, or change passwords.
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const ROOT = process.cwd();

function loadEnv() {
  const file = path.join(ROOT, ".env.local");
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function ok(name, pass, detail = {}) {
  console.log(JSON.stringify({ check: name, pass: Boolean(pass), ...detail }));
  return Boolean(pass);
}

const env = { ...loadEnv(), ...process.env };
const url = String(env.NEXT_PUBLIC_SUPABASE_URL || "");
const secret = String(env.SUPABASE_SECRET_KEY || "");

if (!url.includes(QA) || url.includes(PROD)) {
  console.error("REFUSED: NEXT_PUBLIC_SUPABASE_URL must target QA only");
  process.exit(2);
}
if (!secret) {
  console.error("REFUSED: SUPABASE_SECRET_KEY required for read-only probe");
  process.exit(2);
}

const supabase = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const report = {
  project: QA,
  at: new Date().toISOString(),
  migrationPresent: false,
  indexPresent: null,
  largeCounsellor: null,
  latenciesMs: {},
};

// 1) RPC presence (PostgREST schema cache)
{
  const started = Date.now();
  const { data, error } = await supabase.rpc("count_admission_lead_queues_scoped", {
    p_institution_id: "00000000-0000-4000-8000-000000000000",
    p_actor_user_id: "00000000-0000-4000-8000-000000000001",
    p_assigned_to_user_id: "00000000-0000-4000-8000-000000000001",
    p_scope_ids: [],
    p_include_unscoped: true,
    p_today_start: new Date().toISOString(),
    p_today_end: new Date().toISOString(),
    p_lead_ids: null,
    p_counsellor_scoped: true,
    p_profile: "dashboard",
  });
  const ms = Date.now() - started;
  const errMsg = String(error?.message ?? "");
  const errCode = String(error?.code ?? "");
  const missing =
    Boolean(error) &&
    (errCode === "PGRST202" ||
      errCode === "42883" ||
      /could not find the function|does not exist|schema cache/i.test(errMsg));
  // Successful JSON or DEFINER 42501 both prove presence. Empty/unknown errors do not.
  const reachable =
    (!error && data != null) ||
    (Boolean(error) && !missing && errCode === "42501");
  report.migrationPresent = reachable;
  ok("scoped_queue_rpc_present", report.migrationPresent, {
    ms,
    code: errCode || null,
    message: errMsg ? errMsg.slice(0, 160) : null,
    note: missing
      ? "Migration not applied on QA yet — app will use serialized indexed-head fallback"
      : reachable
        ? !error
          ? "RPC executed via service_role"
          : "RPC present (authz guard rejected synthetic ids)"
        : "RPC response inconclusive — treat as not verified",
    dataPresent: data != null,
  });
}

// 2) Find a TEST counsellor with a large assigned portfolio (read-only)
{
  const { data: memberships, error } = await supabase
    .from("admissions_staff_memberships")
    .select("user_id, institution_id, role_code, status")
    .eq("role_code", "COUNSELLOR")
    .eq("status", "ACTIVE")
    .limit(50);
  if (error) {
    ok("list_counsellors", false, {
      code: error.code || null,
      message: String(error.message || "").slice(0, 160),
      hint: String(error.hint || "").slice(0, 120),
    });
  } else {
    let best = null;
    for (const row of memberships ?? []) {
      const started = Date.now();
      const { count, error: countError } = await supabase
        .from("admission_leads")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", row.institution_id)
        .eq("assigned_to_user_id", row.user_id)
        .is("deleted_at", null);
      const ms = Date.now() - started;
      if (countError) continue;
      const total = count ?? 0;
      if (!best || total > best.total) {
        best = {
          userId: row.user_id,
          institutionId: row.institution_id,
          total,
          headCountMs: ms,
        };
      }
    }
    report.largeCounsellor = best
      ? {
          userIdPrefix: String(best.userId).slice(0, 8),
          institutionIdPrefix: String(best.institutionId).slice(0, 8),
          assignedActiveLeads: best.total,
          singleExactHeadMs: best.headCountMs,
        }
      : null;
    ok("large_counsellor_portfolio_probe", Boolean(best), report.largeCounsellor ?? {});
    if (best) {
      report.latenciesMs.singleExactAssigneeHead = best.headCountMs;

      // 3) Simulate dashboard fan-out: 3 serialized exact heads (ALL + follow-up + overdue)
      const open = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const dayEnd = new Date();
      dayEnd.setUTCHours(23, 59, 59, 999);
      const base = () =>
        supabase
          .from("admission_leads")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", best.institutionId)
          .eq("assigned_to_user_id", best.userId)
          .is("deleted_at", null);

      const t0 = Date.now();
      const all = await base();
      const needs = await base()
        .in("status", open)
        .not("next_follow_up_at", "is", null)
        .gte("next_follow_up_at", dayStart.toISOString())
        .lte("next_follow_up_at", dayEnd.toISOString());
      const overdue = await base()
        .in("status", open)
        .not("next_follow_up_at", "is", null)
        .lt("next_follow_up_at", dayStart.toISOString());
      const serializedMs = Date.now() - t0;
      report.latenciesMs.dashboardThreeHeadsSerialized = serializedMs;

      const t1 = Date.now();
      await Promise.all([
        base(),
        base()
          .in("status", open)
          .not("next_follow_up_at", "is", null)
          .gte("next_follow_up_at", dayStart.toISOString())
          .lte("next_follow_up_at", dayEnd.toISOString()),
        base()
          .in("status", open)
          .not("next_follow_up_at", "is", null)
          .lt("next_follow_up_at", dayStart.toISOString()),
      ]);
      const parallelMs = Date.now() - t1;
      report.latenciesMs.dashboardThreeHeadsParallel = parallelMs;

      ok("dashboard_head_latency_serialized", !all.error && !needs.error && !overdue.error, {
        assignedActiveLeads: best.total,
        serializedMs,
        parallelMs,
        all: all.count ?? null,
        needsFollowUp: needs.count ?? null,
        overdue: overdue.count ?? null,
      });

      // 4) Lead Detail flat PK read (service role) latency
      const { data: sample, error: sampleError } = await supabase
        .from("admission_leads")
        .select("id")
        .eq("institution_id", best.institutionId)
        .eq("assigned_to_user_id", best.userId)
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();
      if (!sampleError && sample?.id) {
        const detailCols =
          "id, institution_id, lead_number, first_name, last_name, email, mobile, status, assigned_to_user_id, programme_id, primary_source_id, source, created_by, converted_application_id, next_follow_up_at, created_at, updated_at";
        const td = Date.now();
        const detail = await supabase
          .from("admission_leads")
          .select(detailCols)
          .eq("id", sample.id)
          .eq("institution_id", best.institutionId)
          .is("deleted_at", null)
          .maybeSingle();
        const detailMs = Date.now() - td;
        report.latenciesMs.leadDetailFlatPk = detailMs;
        ok("lead_detail_flat_pk", !detail.error && Boolean(detail.data), { ms: detailMs });
      } else {
        ok("lead_detail_flat_pk", false, { code: sampleError?.code ?? "NO_SAMPLE" });
      }
    }
  }
}

console.log(JSON.stringify({ summary: report }, null, 2));
if (!report.migrationPresent) {
  console.log(
    "GATE: QA migration apply still required before declaring dashboard RPC latency PASS.",
  );
  process.exitCode = 3;
}
