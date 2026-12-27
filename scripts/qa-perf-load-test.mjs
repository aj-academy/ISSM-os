#!/usr/bin/env node
/**
 * Isolated QA performance load harness for ISSM OS.
 * Refuses Production project refs and the live application host.
 *
 * Usage:
 *   node scripts/qa-perf-load-test.mjs --dry-run
 *   node scripts/qa-perf-load-test.mjs --users=100 --duration-sec=60
 *
 * Full stages require a QA application origin, synthetic users, and
 * ISSM_QA_LOAD_COMMUNICATIONS_DISABLED=true. Production is refused.
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const PRODUCTION_HOST = "one.issm.in";
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const ROOT = process.cwd();

function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((value) => value.startsWith(prefix));
  if (hit) return hit.slice(prefix.length);
  if (process.argv.includes(`--${name}`)) return true;
  return fallback;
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

function refuseProduction(target) {
  const value = String(target ?? "").toLowerCase();
  if (value.includes(PRODUCTION_REF) || value.includes(PRODUCTION_HOST)) {
    throw new Error("Refusing Production load testing.");
  }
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
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: Math.round(sorted[sorted.length - 1] ?? 0),
    avg: Math.round(sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1)),
  };
}

async function sessionCookieHeader(url, anon, email, password) {
  const authClient = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    throw new Error("QA identity sign-in failed");
  }

  const jar = new Map();
  const ssr = createServerClient(url, anon, {
    cookies: {
      getAll() {
        return [...jar.entries()].map(([name, value]) => ({ name, value }));
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          if (!cookie.value) jar.delete(cookie.name);
          else jar.set(cookie.name, cookie.value);
        }
      },
    },
  });
  const { error: setError } = await ssr.auth.setSession({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  if (setError) throw new Error("QA session cookie encoding failed");
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function timedFetch(url, init) {
  const started = Date.now();
  const response = await fetch(url, init);
  return { ms: Date.now() - started, status: response.status, ok: response.ok };
}

async function main() {
  const dryRun = Boolean(arg("dry-run", false));
  const users = Number(arg("users", "0"));
  const durationSec = Number(arg("duration-sec", "0"));
  const qaEnv = parseEnvFile(path.join(ROOT, ".env.storage-qa.local"));
  const loginEnv = {
    ...parseEnvFile(path.join(ROOT, ".env.qa-pr301-logins.local")),
    ...parseEnvFile(path.join(ROOT, ".env.qa-pr411-roles.local")),
  };
  const baseUrl = String(
    process.env.QA_LOAD_BASE_URL ?? arg("base-url", "") ?? "",
  ).replace(/\/$/, "");
  const supabaseUrl = String(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? qaEnv.NEXT_PUBLIC_SUPABASE_URL ?? "",
  );
  const anon = String(
    qaEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? qaEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  );

  refuseProduction(baseUrl);
  refuseProduction(supabaseUrl);

  if (supabaseUrl && !supabaseUrl.includes(QA_REF) && !dryRun) {
    throw new Error("QA load testing requires the QA Supabase project.");
  }

  const plan = {
    qaProject: QA_REF,
    forbidden: [PRODUCTION_REF, PRODUCTION_HOST],
    stages: [100, 300, 600, 1000],
    communications: "must be disabled",
    identities: [
      "REAL counsellor",
      "TEST counsellor",
      "admissions admin",
      "single-campus admin",
      "dual-campus admin",
    ],
  };

  if (dryRun || !users) {
    console.log(JSON.stringify({ ok: true, dryRun: true, plan }, null, 2));
    return;
  }

  if (![100, 300, 600, 1000].includes(users)) {
    throw new Error("users must be 100, 300, 600, or 1000.");
  }
  if (!baseUrl) {
    throw new Error("Set QA_LOAD_BASE_URL to the QA application origin.");
  }
  refuseProduction(baseUrl);
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(baseUrl) && !baseUrl.includes(QA_REF)) {
    throw new Error("QA load testing requires a local or QA application origin.");
  }
  if (process.env.ISSM_QA_LOAD_COMMUNICATIONS_DISABLED !== "true") {
    throw new Error("Set ISSM_QA_LOAD_COMMUNICATIONS_DISABLED=true before QA load testing.");
  }
  if (!anon) {
    throw new Error("QA anon key missing.");
  }

  const identities = [
    {
      label: "faculty",
      email: loginEnv.QA_FACULTY_EMAIL,
      password: loginEnv.QA_FACULTY_PASSWORD,
    },
    {
      label: "coordinator",
      email: loginEnv.QA_FACULTY_COORDINATOR_EMAIL,
      password: loginEnv.QA_FACULTY_COORDINATOR_PASSWORD,
    },
    {
      label: "counsellor",
      email: loginEnv.QA_PR411_COUNSELLOR_A_EMAIL,
      password: loginEnv.QA_PR411_COUNSELLOR_A_PASSWORD,
    },
    {
      label: "student",
      email: loginEnv.QA_ACADEMICS_STUDENT_EMAIL,
      password: loginEnv.QA_ACADEMICS_STUDENT_PASSWORD,
    },
  ].filter((row) => row.email && row.password);

  if (identities.length === 0) {
    throw new Error("No working QA load identities are configured.");
  }

  const sessions = [];
  for (const identity of identities) {
    const cookie = await sessionCookieHeader(supabaseUrl, anon, identity.email, identity.password);
    sessions.push({ label: identity.label, cookie });
  }

  const durationMs = (durationSec || 60) * 1000;
  const deadline = Date.now() + durationMs;
  const latencies = {
    health: [],
    notifications: [],
    academicsUnread: [],
    leadDesk: [],
    academicsOverview: [],
  };
  let requests = 0;
  let failures = 0;
  let unauthorized = 0;

  async function worker(index) {
    const session = sessions[index % sessions.length];
    while (Date.now() < deadline) {
      const headers = {
        cookie: session.cookie,
        "content-type": "application/json",
      };
      const pick = requests % 5;
      requests += 1;
      try {
        let result;
        if (pick === 0) {
          result = await timedFetch(`${baseUrl}/api/health`, { headers });
          latencies.health.push(result.ms);
        } else if (pick === 1) {
          result = await timedFetch(`${baseUrl}/api/notifications?limit=15&page=1&skipTotal=1`, {
            headers,
          });
          latencies.notifications.push(result.ms);
        } else if (pick === 2) {
          result = await timedFetch(`${baseUrl}/api/academics/notifications/unread-count`, {
            headers,
          });
          latencies.academicsUnread.push(result.ms);
        } else if (pick === 3) {
          result = await timedFetch(`${baseUrl}/api/admissions/leads/desk-page`, {
            method: "POST",
            headers,
            body: JSON.stringify({ page: 1, pageSize: 25, skipCount: true }),
          });
          latencies.leadDesk.push(result.ms);
        } else {
          result = await timedFetch(`${baseUrl}/api/academics/admin/dashboard/overview`, {
            method: "POST",
            headers,
            body: JSON.stringify({}),
          });
          latencies.academicsOverview.push(result.ms);
        }
        if (result.status === 401 || result.status === 403) unauthorized += 1;
        else if (!result.ok) failures += 1;
      } catch {
        failures += 1;
      }
    }
  }

  const started = Date.now();
  await Promise.all(Array.from({ length: users }, (_, index) => worker(index)));
  const elapsedMs = Date.now() - started;
  const errorRate = requests === 0 ? 1 : failures / requests;
  const report = {
    ok: errorRate < 0.01,
    started: true,
    users,
    durationSec: durationSec || 60,
    elapsedMs,
    requests,
    failures,
    unauthorized,
    errorRate,
    identities: sessions.map((row) => row.label),
    latencyMs: {
      health: stats(latencies.health),
      notifications: stats(latencies.notifications),
      academicsUnread: stats(latencies.academicsUnread),
      leadDesk: stats(latencies.leadDesk),
      academicsOverview: stats(latencies.academicsOverview),
    },
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
