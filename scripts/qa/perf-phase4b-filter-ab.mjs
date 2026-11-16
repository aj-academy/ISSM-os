/**
 * Phase 4B status-filter A/B — hard navigation timing + request counts.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PARENT = path.resolve(ROOT, "..", "ISSM-os");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const BASE = process.env.PERF339_BASE || "http://127.0.0.1:3394";
const LABEL = process.env.PERF339_LABEL || "filter-diag";
const TRIALS = Math.max(1, Number(process.env.PERF339_TRIALS || 10));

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
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}
function summarize(values) {
  const sorted = [...values].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    min: sorted[0] ?? null,
    max: sorted[sorted.length - 1] ?? null,
  };
}

const logins = {
  ...loadEnv(path.join(PARENT, ".env.qa-pr301-logins.local")),
  ...loadEnv(path.join(ROOT, ".env.qa-pr301-logins.local")),
};
const local = loadEnv(path.join(ROOT, ".env.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
if (!url.includes(QA) || url.includes(PROD)) throw new Error("REFUSED: QA only");
const email = logins.QA_ADMISSIONS_ADMIN_EMAIL;
const password = logins.QA_ADMISSIONS_ADMIN_PASSWORD;
if (!email || !password) throw new Error("REFUSED: login missing");

function log(msg) {
  console.error(`[perf4b-filter] ${msg}`);
}

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"], input[name="password"]').first().fill(password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 90_000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  await page.waitForSelector("nav, main", { timeout: 90_000 });
}

async function main() {
  log(`start label=${LABEL} base=${BASE} trials=${TRIALS}`);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);

  const samples = [];
  for (let i = 0; i < TRIALS; i += 1) {
    await page.goto(`${BASE}/admissions/applications`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });
    await page.waitForSelector("main, nav", { timeout: 45_000 });
    let requestCount = 0;
    let docs = 0;
    const onReq = (req) => {
      if (!req.url().startsWith(BASE)) return;
      requestCount += 1;
      if (req.resourceType() === "document") docs += 1;
    };
    page.on("request", onReq);
    const t0 = Date.now();
    await page.goto(`${BASE}/admissions/applications?status=SUBMITTED&page=1`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    });
    await page.waitForSelector("main, nav", { timeout: 45_000 });
    await page
      .waitForFunction(() => !document.body?.innerText?.includes("Loading Applications"), {
        timeout: 45_000,
      })
      .catch(() => undefined);
    const usefulMs = Date.now() - t0;
    page.off("request", onReq);
    samples.push({ ok: true, usefulMs, requestCount, docs });
    log(`filter ${i + 1}/${TRIALS} useful=${usefulMs}ms req=${requestCount} docs=${docs}`);
  }

  await browser.close();
  const report = {
    label: LABEL,
    baseUrl: BASE,
    generatedAt: new Date().toISOString(),
    usefulMs: summarize(samples.map((s) => s.usefulMs)),
    requestCount: summarize(samples.map((s) => s.requestCount)),
    samples,
  };
  const outDir = path.join(ROOT, "docs/performance/evidence");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `perf-phase4b-filter-${LABEL}.json`);
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ outFile, summary: report }, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
