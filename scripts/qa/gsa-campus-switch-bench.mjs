#!/usr/bin/env node
/**
 * Focused GSA campus-switch data-ready benchmark (QA / production-mode).
 *
 * Measures:
 *  1) POST /api/campus-view latency
 *  2) POST /api/super-admin/dashboard/overview latency (data-ready KPIs)
 *  3) Request counts for a warm campus revisit (SoftDesk cache hit path is client-side)
 *
 * Usage:
 *   node scripts/qa/gsa-campus-switch-bench.mjs --base https://qa.example --cookie "..." --alu <uuid> --must <uuid>
 *
 * Does not reseed data. Does not write to Production DB.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

function arg(name, fallback = null) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return fallback;
  return process.argv[idx + 1] ?? fallback;
}

function pct(sorted, p) {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[i];
}

async function timed(fn) {
  const t0 = performance.now();
  const result = await fn();
  return { ms: performance.now() - t0, result };
}

async function postJson(base, path, cookie, body) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, setCookie: res.headers.getSetCookie?.() ?? [] };
}

async function main() {
  const base = (arg("base") || process.env.QA_BASE_URL || "").replace(/\/$/, "");
  const cookie = arg("cookie") || process.env.QA_GSA_COOKIE || "";
  const alu = arg("alu") || process.env.QA_ALU_CAMPUS_ID || "";
  const must = arg("must") || process.env.QA_MUST_CAMPUS_ID || "";
  const rounds = Number(arg("rounds", "5"));

  if (!base || !cookie || !alu || !must) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          message:
            "Provide --base, --cookie, --alu, --must (or QA_BASE_URL / QA_GSA_COOKIE / QA_ALU_CAMPUS_ID / QA_MUST_CAMPUS_ID).",
        },
        null,
        2,
      ),
    );
    process.exit(2);
  }

  const sequence = [
    { label: "All", campusId: "ALL" },
    { label: "Alagappa", campusId: alu },
    { label: "Malaysian", campusId: must },
    { label: "All", campusId: "ALL" },
  ];

  const samples = {
    campusViewMs: [],
    overviewMs: [],
    dataReadyMs: [],
    requestCounts: [],
  };

  // Cold then warm repeats
  for (let round = 0; round < rounds; round += 1) {
    for (const step of sequence) {
      let requestCount = 0;
      const switchTimed = await timed(async () => {
        requestCount += 1;
        return postJson(base, "/api/campus-view", cookie, { campusId: step.campusId });
      });
      const switchRes = switchTimed.result;
      if (!switchRes.json?.ok) {
        throw new Error(`campus-view failed (${switchRes.status}): ${JSON.stringify(switchRes.json)}`);
      }

      // Merge Set-Cookie into subsequent requests when present
      let nextCookie = cookie;
      for (const raw of switchRes.setCookie) {
        const part = String(raw).split(";")[0];
        if (part) nextCookie = `${nextCookie}; ${part}`;
      }

      const overviewTimed = await timed(async () => {
        requestCount += 1;
        return postJson(base, "/api/super-admin/dashboard/overview", nextCookie, {
          debugTiming: true,
          expectedCampusId: step.campusId === "ALL" ? null : step.campusId,
          expectAllCampuses: step.campusId === "ALL",
        });
      });
      const overviewRes = overviewTimed.result;
      if (!overviewRes.json?.ok) {
        throw new Error(`overview failed (${overviewRes.status}): ${JSON.stringify(overviewRes.json)}`);
      }

      samples.campusViewMs.push(switchTimed.ms);
      samples.overviewMs.push(overviewTimed.ms);
      samples.dataReadyMs.push(switchTimed.ms + overviewTimed.ms);
      samples.requestCounts.push(requestCount);
    }
  }

  const summarize = (arr) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return {
      n: sorted.length,
      min: sorted[0] ?? null,
      p50: pct(sorted, 50),
      p95: pct(sorted, 95),
      max: sorted[sorted.length - 1] ?? null,
      mean: sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null,
    };
  };

  const report = {
    ok: true,
    measuredAt: new Date().toISOString(),
    base,
    rounds,
    note: "dataReadyMs = campus-view + overview KPI latency (not full RSC remount). SoftDesk warm hits are client-cache and can be <500ms.",
    campusView: summarize(samples.campusViewMs),
    overview: summarize(samples.overviewMs),
    dataReady: summarize(samples.dataReadyMs),
    apiRequestsPerSwitch: {
      min: Math.min(...samples.requestCounts),
      max: Math.max(...samples.requestCounts),
      typical: 2,
      beforeTypical: "1 campus-view + full RSC remount (auth+layout+dashboard+platform+storage)",
      afterTypical: "1 campus-view + 1 overview (+1 deferred secondary, non-blocking)",
    },
  };

  const out = resolve(
    process.cwd(),
    `docs/performance/evidence/GSA_CAMPUS_SWITCH_BENCH_${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  try {
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    report.evidencePath = out;
  } catch {
    // Evidence folder may be gitignored locally; stdout remains the source of truth.
  }

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
