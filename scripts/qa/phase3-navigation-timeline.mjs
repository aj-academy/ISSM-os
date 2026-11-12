/**
 * Phase 3 — correlated soft/hard navigation timeline (QA only).
 * Captures RSC waterfalls, click→FMP, Server-Timing headers, long tasks.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = "D:\\ISSM ADMISSION\\ISSM-os-p0-performance-qa";
const PARENT = "D:\\ISSM ADMISSION\\ISSM-os";
const OUT = "D:\\ISSM ADMISSION\\ISSM-PERFORMANCE-ROOTCAUSE-2026-11-12\\evidence";
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const BASE = process.env.PHASE3_BASE || "http://127.0.0.1:3320";

function loadEnv(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const storage = loadEnv(path.join(PARENT, ".env.storage-qa.local"));
const logins = loadEnv(path.join(PARENT, ".env.qa-pr301-logins.local"));
const local = loadEnv(path.join(ROOT, ".env.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || storage.NEXT_PUBLIC_SUPABASE_URL || "";
if (!url.includes(QA) || url.includes(PROD)) throw new Error("REFUSED non-QA");
if ((logins.ISSM_QA_PROJECT_REF || storage.ISSM_QA_PROJECT_REF) !== QA) {
  throw new Error("REFUSED QA ref mismatch");
}

fs.mkdirSync(OUT, { recursive: true });

const email = logins.QA_ADMISSIONS_ADMIN_EMAIL;
const password = logins.QA_ADMISSIONS_ADMIN_PASSWORD;

async function login(page) {
  await page.goto(`${BASE}/admissions/login`, { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  const t0 = Date.now();
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 90_000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  await page.waitForSelector("nav, .issm-shell, main", { timeout: 90_000 });
  return { usableMs: Date.now() - t0, url: page.url() };
}

function attachNetwork(page, bucket) {
  page.on("request", (req) => {
    const u = req.url();
    if (!u.includes(BASE.replace("127.0.0.1", "localhost")) && !u.includes("127.0.0.1:3320") && !u.includes("localhost:3320")) {
      if (u.includes("_rsc") || u.includes("/admissions/")) {
        /* keep local only below */
      }
    }
    if (!u.includes(":3320")) return;
    bucket.requests.push({
      id: req.url() + "|" + Date.now(),
      url: u.slice(0, 220),
      method: req.method(),
      resourceType: req.resourceType(),
      start: Date.now(),
      headers: req.headers(),
    });
  });
  page.on("response", async (res) => {
    const u = res.url();
    if (!u.includes(":3320")) return;
    const startEntry = [...bucket.requests].reverse().find((r) => r.url === u.slice(0, 220) && !r.end);
    const end = Date.now();
    let serverTiming = res.headers()["server-timing"] || null;
    if (startEntry) {
      startEntry.end = end;
      startEntry.duration = end - startEntry.start;
      startEntry.status = res.status();
      startEntry.serverTiming = serverTiming;
    } else {
      bucket.responses.push({
        url: u.slice(0, 220),
        status: res.status(),
        end,
        serverTiming,
      });
    }
  });
}

async function enableLongTasks(page) {
  await page.addInitScript(() => {
    window.__issmLongTasks = [];
    try {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__issmLongTasks.push({
            name: e.name,
            duration: Math.round(e.duration),
            startTime: Math.round(e.startTime),
          });
        }
      });
      obs.observe({ entryTypes: ["longtask"] });
    } catch {
      /* unsupported */
    }
  });
}

async function measureSoftNav(page, label) {
  const bucket = { requests: [], responses: [], label };
  const onReq = (req) => {
    const u = req.url();
    if (!u.includes(":3320")) return;
    bucket.requests.push({
      url: u.slice(0, 260),
      method: req.method(),
      type: req.resourceType(),
      start: Date.now(),
    });
  };
  const onRes = async (res) => {
    const u = res.url();
    if (!u.includes(":3320")) return;
    const row = [...bucket.requests].reverse().find((r) => r.url === u.slice(0, 260) && r.duration == null);
    const end = Date.now();
    const serverTiming = res.headers()["server-timing"] || null;
    if (row) {
      row.end = end;
      row.duration = end - row.start;
      row.status = res.status();
      row.serverTiming = serverTiming;
    }
  };
  page.on("request", onReq);
  page.on("response", onRes);

  // Warm shell on a sibling route that keeps Admissions layout mounted.
  await page.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("nav, .issm-shell, main", { timeout: 90_000 }).catch(() => null);
  await page.waitForTimeout(500);

  // Accordion nav: Applications lives under "Admissions Process" and is not in the
  // DOM until that group is expanded. Phase 2's ~20s "soft-nav" was mostly a 15s
  // Playwright click timeout against a missing link, then hard-nav fallback.
  const appsLink = page.locator('a.issm-nav-btn[href*="/admissions/applications"]').first();
  if (!(await appsLink.isVisible().catch(() => false))) {
    const groupToggle = page.getByRole("button", { name: /Admissions Process/i }).first();
    if (await groupToggle.isVisible().catch(() => false)) {
      await groupToggle.click();
      await page.waitForTimeout(200);
    }
  }
  if (!(await appsLink.isVisible().catch(() => false))) {
    const hrefs = await page.locator("a.issm-nav-btn").evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute("href")),
    );
    throw new Error(`Applications sidebar link missing after expand. hrefs=${JSON.stringify(hrefs)}`);
  }

  const tClick = Date.now();
  let pendingMs = null;
  const pendingSeen = page
    .locator(".issm-nav-btn-pending, a[aria-busy='true']")
    .first()
    .waitFor({ timeout: 500 })
    .then(() => {
      pendingMs = Date.now() - tClick;
      return true;
    })
    .catch(() => false);

  await appsLink.click({ timeout: 5_000 });
  const pending = await pendingSeen;

  const loadingMs = await page
    .getByLabel("Loading applications")
    .waitFor({ timeout: 5_000 })
    .then(() => Date.now() - tClick)
    .catch(() => null);

  const pathChangeMs = await page
    .waitForURL((u) => u.pathname.includes("/admissions/applications"), { timeout: 90_000 })
    .then(() => Date.now() - tClick)
    .catch(() => null);

  const tableMs = await page
    .locator("table thead")
    .first()
    .waitFor({ timeout: 90_000 })
    .then(() => Date.now() - tClick)
    .catch(() => null);

  const titleMs = await page
    .getByRole("heading", { name: "Applications" })
    .first()
    .waitFor({ timeout: 5_000 })
    .then(() => Date.now() - tClick)
    .catch(() => null);

  await page.waitForTimeout(200);
  const longTasks = await page.evaluate(() => window.__issmLongTasks || []);

  page.off("request", onReq);
  page.off("response", onRes);

  const rsc = bucket.requests.filter(
    (r) => r.url.includes("_rsc") || r.url.includes("/admissions/applications"),
  );
  const appsRsc = rsc.filter((r) => r.url.includes("/admissions/applications"));

  return {
    label,
    mode: "soft",
    pending,
    pendingMs,
    loadingMs,
    pathChangeMs,
    titleMs,
    tableMs,
    totalMs: Date.now() - tClick,
    appsRsc: appsRsc.map((r) => ({
      duration: r.duration,
      status: r.status,
      serverTiming: r.serverTiming,
      url: r.url,
    })),
    appsRscMaxMs: appsRsc.reduce((m, r) => Math.max(m, r.duration || 0), 0),
    appsRscCount: appsRsc.length,
    allLocalRequestCount: bucket.requests.length,
    longTasks: longTasks.slice(-20),
    longTaskTotalMs: longTasks.reduce((s, t) => s + (t.duration || 0), 0),
  };
}

async function measureHardNav(page, label) {
  const bucket = { requests: [] };
  const onReq = (req) => {
    const u = req.url();
    if (!u.includes(":3320")) return;
    bucket.requests.push({ url: u.slice(0, 260), start: Date.now() });
  };
  const onRes = (res) => {
    const u = res.url();
    if (!u.includes(":3320")) return;
    const row = [...bucket.requests].reverse().find((r) => r.url === u.slice(0, 260) && r.duration == null);
    if (row) {
      row.end = Date.now();
      row.duration = row.end - row.start;
      row.status = res.status();
      row.serverTiming = res.headers()["server-timing"] || null;
    }
  };
  page.on("request", onReq);
  page.on("response", onRes);

  const t0 = Date.now();
  await page.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded" });
  const domMs = Date.now() - t0;
  const tableMs = await page
    .locator("table thead")
    .first()
    .waitFor({ timeout: 90_000 })
    .then(() => Date.now() - t0)
    .catch(() => null);

  page.off("request", onReq);
  page.off("response", onRes);

  const apps = bucket.requests.filter((r) => r.url.includes("/admissions/applications"));
  return {
    label,
    mode: "hard",
    domMs,
    tableMs,
    appsRscMaxMs: apps.reduce((m, r) => Math.max(m, r.duration || 0), 0),
    appsDoc: apps
      .filter((r) => !r.url.includes("_rsc"))
      .map((r) => ({ duration: r.duration, serverTiming: r.serverTiming, status: r.status })),
  };
}

async function measureLoginStages(page) {
  const stages = {};
  const net = [];
  page.on("request", (req) => {
    if (!req.url().includes(":3320") && !req.url().includes("supabase")) return;
    net.push({ url: req.url().slice(0, 180), start: Date.now(), kind: "start" });
  });
  page.on("response", (res) => {
    const u = res.url();
    if (!u.includes(":3320") && !u.includes("supabase")) return;
    net.push({
      url: u.slice(0, 180),
      end: Date.now(),
      status: res.status(),
      serverTiming: res.headers()["server-timing"] || null,
    });
  });

  const t0 = Date.now();
  await page.goto(`${BASE}/admissions/login`, { waitUntil: "domcontentloaded" });
  stages.loginPageMs = Date.now() - t0;
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  const tSubmit = Date.now();
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 90_000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  stages.redirectDoneMs = Date.now() - tSubmit;
  await page.waitForSelector("nav, .issm-shell, main", { timeout: 90_000 });
  stages.usableMs = Date.now() - t0;
  stages.landingUrl = page.url();
  stages.supabaseAuthHits = net.filter((n) => /supabase\.co.*auth/i.test(n.url)).length;
  stages.serverTimingSamples = net.filter((n) => n.serverTiming).slice(0, 10);
  return stages;
}

const report = {
  sha: null,
  base: BASE,
  qa_ref: QA,
  started_at: new Date().toISOString(),
  hardware: {
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus()?.length,
    totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
  },
  experiments: {},
  login: {},
};

async function main() {
  const { execSync } = await import("node:child_process");
  report.sha = execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await enableLongTasks(page);

  // Login once for nav experiments
  const bootLogin = await login(page);
  report.login.boot = bootLogin;

  // Experiment A/C: current (prefetch disabled) soft nav × 5
  const softCurrent = [];
  for (let i = 0; i < 5; i++) {
    const m = await measureSoftNav(page, `soft-current-${i + 1}`);
    softCurrent.push(m);
    console.log(`[soft-current ${i + 1}] table=${m.tableMs} rscMax=${m.appsRscMaxMs} loading=${m.loadingMs} path=${m.pathChangeMs}`);
  }
  report.experiments.soft_prefetch_disabled = softCurrent;

  // Experiment D: hard nav × 5
  const hard = [];
  for (let i = 0; i < 5; i++) {
    await page.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
    const m = await measureHardNav(page, `hard-${i + 1}`);
    hard.push(m);
    console.log(`[hard ${i + 1}] table=${m.tableMs} docMax=${m.appsRscMaxMs}`);
  }
  report.experiments.hard_nav = hard;

  // Experiment F: direct URL soft via router.push equivalent (goto applications from leads using location)
  // already covered by hard; add router.navigate via evaluate
  await page.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("main", { timeout: 60_000 }).catch(() => null);
  const tRouter = Date.now();
  await page.evaluate(() => {
    window.next?.router?.push?.("/admissions/applications");
  });
  // fallback if next.router not exposed
  const stillLeads = page.url().includes("/leads");
  if (stillLeads) {
    await page.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded" });
  }
  const routerTable = await page
    .locator("table thead")
    .first()
    .waitFor({ timeout: 90_000 })
    .then(() => Date.now() - tRouter)
    .catch(() => null);
  report.experiments.router_or_hard_fallback = { stillLeads, routerTable };

  // Login stages with fresh context × 5
  const loginSamples = [];
  for (let i = 0; i < 5; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    const s = await measureLoginStages(p);
    loginSamples.push(s);
    console.log(`[login ${i + 1}] usable=${s.usableMs} redirect=${s.redirectDoneMs}`);
    await ctx.close();
  }
  report.login.stages = loginSamples;

  report.finished_at = new Date().toISOString();
  const out = path.join(OUT, "phase3-timeline.json");
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log("WROTE", out);

  // Quick summary
  const softTables = softCurrent.map((s) => s.tableMs).filter((n) => n != null);
  const softRsc = softCurrent.map((s) => s.appsRscMaxMs).filter((n) => n != null);
  const hardTables = hard.map((s) => s.tableMs).filter((n) => n != null);
  console.log(
    JSON.stringify(
      {
        soft_table_p50: softTables.sort((a, b) => a - b)[Math.floor(softTables.length / 2)],
        soft_rsc_p50: softRsc.sort((a, b) => a - b)[Math.floor(softRsc.length / 2)],
        hard_table_p50: hardTables.sort((a, b) => a - b)[Math.floor(hardTables.length / 2)],
      },
      null,
      2,
    ),
  );

  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
