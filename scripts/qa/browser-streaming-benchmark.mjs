import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "@playwright/test";

const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const PORT = 3396;
const BASE = `http://127.0.0.1:${PORT}`;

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
const logins = loadEnv(".env.qa-pr301-logins.local");

const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
if (!url.includes(QA_REF) || url.includes(PROD_REF)) {
  console.error("FATAL: Refusing non-QA environment.");
  process.exit(1);
}

const email = logins.QA_ADMISSIONS_ADMIN_EMAIL;
const password = logins.QA_ADMISSIONS_ADMIN_PASSWORD;
if (!email || !password) {
  console.error("FATAL: Missing QA admissions login credentials.");
  process.exit(1);
}

console.log("Starting Next.js production server on port", PORT, "...");
const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
  stdio: ["ignore", "pipe", "pipe"],
  shell: true,
  env: { ...process.env, PORT: String(PORT) },
});

server.stdout.on("data", (d) => {
  const str = d.toString();
  if (str.includes("Ready in") || str.includes("started server on")) {
    process.stdout.write(`[Server] ${str}`);
  }
});
server.stderr.on("data", (d) => process.stderr.write(`[Server Err] ${d.toString()}`));

async function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(BASE, (res) => {
          resolve(res.statusCode);
        });
        req.on("error", reject);
        req.setTimeout(1000, () => {
          req.destroy();
          reject(new Error("timeout"));
        });
      });
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("Server failed to start in time");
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

try {
  await waitForServer();
  console.log("Next.js server is ready at", BASE);

  const browser = await chromium.launch({
    headless: true,
    executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  console.log("Authenticating QA Admin at /login ...");
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"], input[name="password"]').first().fill(password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 90000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  console.log("Logged in successfully. Navigated to:", page.url());

  const trials = 8;
  const results = [];

  console.log(`\nRunning ${trials} browser rendering benchmarks on /admissions/leads...`);
  for (let i = 0; i < trials; i++) {
    // Navigate away to dashboard first for a realistic cold navigation
    await page.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(500);

    const t0 = performance.now();
    let skeletonMs = null;
    let firstRowMs = null;
    let kpiCompleteMs = null;
    let settledMs = null;

    // Start navigation
    const navPromise = page.goto(`${BASE}/admissions/leads`, { waitUntil: "networkidle", timeout: 60000 });

    // Monitor appearance of skeleton
    const skeletonWatcher = page
      .waitForSelector('[data-testid="lead-queue-skeleton"], [data-testid="lead-queue-cards"]', {
        state: "attached",
        timeout: 60000,
      })
      .then(async (el) => {
        const testId = await el.getAttribute("data-testid");
        skeletonMs = Math.round(performance.now() - t0);
        return testId;
      })
      .catch(() => null);

    // Monitor appearance of first lead row
    const rowWatcher = page
      .waitForSelector("tbody tr", { state: "attached", timeout: 60000 })
      .then(() => {
        firstRowMs = Math.round(performance.now() - t0);
      })
      .catch(() => null);

    // Monitor resolution of final KPI cards
    const kpiWatcher = page
      .waitForSelector('[data-testid="lead-queue-cards"]', { state: "attached", timeout: 60000 })
      .then(() => {
        kpiCompleteMs = Math.round(performance.now() - t0);
      })
      .catch(() => null);

    await Promise.all([navPromise, skeletonWatcher, rowWatcher, kpiWatcher]);
    settledMs = Math.round(performance.now() - t0);

    const trialData = {
      trial: i + 1,
      skeletonMs: skeletonMs ?? 0,
      firstRowMs: firstRowMs ?? 0,
      kpiCompleteMs: kpiCompleteMs ?? 0,
      settledMs,
    };
    results.push(trialData);
    console.log(
      `Trial ${i + 1}/${trials}: Skeleton=${trialData.skeletonMs}ms | FirstRow=${trialData.firstRowMs}ms | KPIComplete=${trialData.kpiCompleteMs}ms | Settled=${trialData.settledMs}ms`,
    );
  }

  await browser.close();

  const skeletonStats = stats(results.map((r) => r.skeletonMs));
  const rowStats = stats(results.map((r) => r.firstRowMs));
  const kpiStats = stats(results.map((r) => r.kpiCompleteMs));
  const settledStats = stats(results.map((r) => r.settledMs));

  console.log("\n==========================================");
  console.log("ACTUAL BROWSER RENDERING PERFORMANCE SUMMARY");
  console.log("==========================================");
  console.log(`Observations: ${results.length} trials`);
  console.log(`KPI Skeleton Appearance   : p50 = ${skeletonStats.p50}ms | p95 = ${skeletonStats.p95}ms | min = ${skeletonStats.min}ms`);
  console.log(`First Leads Row Visible   : p50 = ${rowStats.p50}ms | p95 = ${rowStats.p95}ms | min = ${rowStats.min}ms`);
  console.log(`KPI Cards Complete        : p50 = ${kpiStats.p50}ms | p95 = ${kpiStats.p95}ms | min = ${kpiStats.min}ms`);
  console.log(`Full Page Settlement      : p50 = ${settledStats.p50}ms | p95 = ${settledStats.p95}ms | min = ${settledStats.min}ms`);
} catch (err) {
  console.error("Benchmark failure:", err);
} finally {
  console.log("Shutting down Next.js server...");
  server.kill("SIGKILL");
  process.exit(0);
}
