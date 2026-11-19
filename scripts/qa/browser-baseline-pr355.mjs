import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const PORT = 3397;
const BASE = `http://127.0.0.1:${PORT}`;
const PR355_DIR = "D:\\ISSM ADMISSION\\ISSM-os-leads-perf-qa-20261117";

function parseEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, "utf-8");
  const result = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

const logins = parseEnv(path.join(PR355_DIR, ".env.qa-pr301-logins.local"));
const email = logins.QA_ADMISSIONS_ADMIN_EMAIL;
const password = logins.QA_ADMISSIONS_ADMIN_PASSWORD;

if (!email || !password) {
  console.error("FATAL: Missing QA admissions login credentials in PR355 worktree.");
  process.exit(1);
}

function waitForServer(timeoutMs = 60000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function ping() {
      const req = http.get(BASE, (res) => {
        if (res.statusCode && res.statusCode < 500) {
          resolve(true);
        } else {
          setTimeout(ping, 300);
        }
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error("Timeout waiting for PR 355 Next.js server"));
        } else {
          setTimeout(ping, 300);
        }
      });
      req.end();
    }
    ping();
  });
}

function percentile(arr, p) {
  if (arr.length === 0) return 0;
  const idx = (p / 100) * (arr.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  const weight = idx - lower;
  return Math.round(arr[lower] * (1 - weight) + arr[upper] * weight);
}

function stats(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  return {
    n: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    min: Math.round(sorted[0] ?? 0),
    max: Math.round(sorted[sorted.length - 1] ?? 0),
    avg: Math.round(sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1)),
  };
}

console.log("Starting PR #355 Next.js production server on port", PORT, "...");
const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
  cwd: PR355_DIR,
  stdio: ["ignore", "pipe", "pipe"],
  shell: true,
  env: { ...process.env, PORT: String(PORT) },
});

server.stdout.on("data", (d) => {
  const s = d.toString().trim();
  if (s) console.log("[PR355 Server]", s);
});
server.stderr.on("data", (d) => {
  const s = d.toString().trim();
  if (s && !s.includes("themeColor")) console.log("[PR355 Server Err]", s);
});

try {
  await waitForServer();
  console.log("PR #355 server is ready at", BASE);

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

  console.log(`\nRunning ${trials} baseline browser rendering benchmarks on PR #355 /admissions/leads...`);
  for (let i = 0; i < trials; i++) {
    await page.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(500);

    const t0 = performance.now();
    let firstRowMs = null;
    let kpiCompleteMs = null;
    let settledMs = null;

    const navPromise = page.goto(`${BASE}/admissions/leads`, { waitUntil: "networkidle", timeout: 60000 });

    const rowWatcher = page
      .waitForSelector("tbody tr", { state: "attached", timeout: 60000 })
      .then(() => {
        firstRowMs = Math.round(performance.now() - t0);
      })
      .catch(() => null);

    const kpiWatcher = page
      .waitForSelector('a[href*="queue="]', { state: "attached", timeout: 60000 })
      .then(() => {
        kpiCompleteMs = Math.round(performance.now() - t0);
      })
      .catch(() => null);

    await Promise.all([navPromise, rowWatcher, kpiWatcher]);
    settledMs = Math.round(performance.now() - t0);

    const trialData = {
      trial: i + 1,
      firstRowMs: firstRowMs ?? 0,
      kpiCompleteMs: kpiCompleteMs ?? 0,
      settledMs,
    };
    results.push(trialData);
    console.log(
      `Trial ${i + 1}/${trials}: FirstRow=${trialData.firstRowMs}ms | KPIComplete=${trialData.kpiCompleteMs}ms | Settled=${trialData.settledMs}ms`,
    );
  }

  await browser.close();

  const firstRowStats = stats(results.map((r) => r.firstRowMs));
  const kpiStats = stats(results.map((r) => r.kpiCompleteMs));
  const settledStats = stats(results.map((r) => r.settledMs));

  console.log("\n==========================================");
  console.log("PR #355 (BASELINE) BROWSER RENDERING PERFORMANCE SUMMARY");
  console.log("==========================================");
  console.log(`Observations: ${results.length} trials`);
  console.log(
    `First Leads Row Visible   : p50 = ${firstRowStats.p50}ms | p95 = ${firstRowStats.p95}ms | min = ${firstRowStats.min}ms`,
  );
  console.log(
    `KPI Cards Complete        : p50 = ${kpiStats.p50}ms | p95 = ${kpiStats.p95}ms | min = ${kpiStats.min}ms`,
  );
  console.log(
    `Full Page Settlement      : p50 = ${settledStats.p50}ms | p95 = ${settledStats.p95}ms | min = ${settledStats.min}ms`,
  );
} catch (err) {
  console.error("Benchmark failure:", err);
} finally {
  console.log("Shutting down PR #355 Next.js server...");
  server.kill("SIGTERM");
  try {
    process.kill(server.pid, "SIGTERM");
  } catch {}
}
