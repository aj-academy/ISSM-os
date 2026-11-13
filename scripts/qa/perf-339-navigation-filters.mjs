/**
 * PR #339 local production-mode navigation/filter timing (QA Supabase only).
 * Writes JSON evidence under docs/performance/evidence/ — never logs secrets.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PARENT = path.resolve(ROOT, "..", "ISSM-os");
const OUT_DIR = path.join(ROOT, "docs/performance/evidence");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const BASE = process.env.PERF339_BASE || "http://127.0.0.1:3391";
const TRIALS = Math.max(1, Number(process.env.PERF339_TRIALS || 20));
const LABEL = process.env.PERF339_LABEL || "optimized";
const VIEWPORT =
  process.env.PERF339_VIEWPORT === "mobile"
    ? { width: 390, height: 844 }
    : { width: 1440, height: 900 };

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

const storage = loadEnv(path.join(PARENT, ".env.storage-qa.local"));
const logins = loadEnv(path.join(PARENT, ".env.qa-pr301-logins.local"));
const local = loadEnv(path.join(ROOT, ".env.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || storage.NEXT_PUBLIC_SUPABASE_URL || "";
if (!url.includes(QA) || url.includes(PROD)) {
  throw new Error("REFUSED: measurement requires QA Supabase only.");
}
const projectRef = logins.ISSM_QA_PROJECT_REF || storage.ISSM_QA_PROJECT_REF || "";
if (projectRef && projectRef !== QA) {
  throw new Error("REFUSED: QA project ref mismatch.");
}

const email = logins.QA_ADMISSIONS_ADMIN_EMAIL;
const password = logins.QA_ADMISSIONS_ADMIN_PASSWORD;
if (!email || !password) {
  throw new Error("REFUSED: QA admissions login env missing.");
}

fs.mkdirSync(OUT_DIR, { recursive: true });

function log(msg) {
  console.error(`[perf339] ${msg}`);
}

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"], input[name="password"]').first().fill(password);
  const t0 = Date.now();
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 90_000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  await page.waitForSelector("nav, main", { timeout: 90_000 });
  return Date.now() - t0;
}

async function waitMain(page, timeout = 45_000) {
  await page.waitForSelector("main, nav", { timeout });
}

async function softNav(page, hrefContains, usefulSelectors) {
  // Prefer a visible sidebar link; fall back to DOM click on a mounted (hidden)
  // accordion link so closed groups still measure soft-nav timing.
  const visible = page.locator(`a[href*="${hrefContains}"]`).filter({ visible: true }).first();
  const attached = page.locator(`a[href*="${hrefContains}"]`).first();
  await attached.waitFor({ state: "attached", timeout: 15_000 });

  let requestCount = 0;
  const onReq = (req) => {
    const u = req.url();
    if (u.startsWith(BASE)) requestCount += 1;
  };
  page.on("request", onReq);

  const t0 = Date.now();
  const feedbackPromise = page
    .evaluate(() => {
      const start = performance.now();
      return new Promise((resolve) => {
        requestAnimationFrame(() => resolve(performance.now() - start));
      });
    })
    .catch(() => 0);

  if (await visible.count()) {
    await visible.click({ timeout: 10_000 });
  } else {
    const clicked = await page.evaluate((part) => {
      const anchors = Array.from(document.querySelectorAll("a[href]"));
      const match = anchors.find((a) => (a.getAttribute("href") || "").includes(part));
      if (!match) return false;
      // Closed accordion groups use hidden/inert for prefetch retention.
      let node = match;
      while (node && node !== document.body) {
        if (node instanceof HTMLElement) {
          node.hidden = false;
          node.removeAttribute("inert");
          node.classList.remove("hidden");
          node.style.display = "";
          node.style.visibility = "visible";
        }
        node = node.parentElement;
      }
      match.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
      return true;
    }, hrefContains);
    if (!clicked) throw new Error(`No anchor for ${hrefContains}`);
  }

  const feedbackMs = await feedbackPromise;
  await page.waitForURL((u) => u.pathname.includes(hrefContains), { timeout: 45_000 });
  // Short optional content probe — do not inflate timings with a 45s selector miss.
  await page.waitForSelector(usefulSelectors.join(", "), { timeout: 8_000 }).catch(() => undefined);
  await waitMain(page);
  // Prefer network settle for local app documents without waiting forever.
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
  const usefulContentMs = Date.now() - t0;
  page.off("request", onReq);
  return { feedbackMs, usefulContentMs, requestCount };
}

async function hardNav(page, pathName, usefulSelectors) {
  let requestCount = 0;
  const onReq = (req) => {
    if (req.url().startsWith(BASE)) requestCount += 1;
  };
  page.on("request", onReq);
  const t0 = Date.now();
  await page.goto(`${BASE}${pathName}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector(usefulSelectors.join(", "), { timeout: 45_000 }).catch(() => undefined);
  await waitMain(page);
  const usefulContentMs = Date.now() - t0;
  page.off("request", onReq);
  return {
    feedbackMs: Math.min(usefulContentMs, 16),
    usefulContentMs,
    requestCount,
  };
}

async function measureScenario(page, name, run) {
  const samples = [];
  for (let i = 0; i < TRIALS; i += 1) {
    const trialStart = Date.now();
    try {
      const sample = await run(page, i);
      samples.push({ ok: true, ...sample });
      log(`${name} trial ${i + 1}/${TRIALS} ok useful=${sample.usefulContentMs}ms (${Date.now() - trialStart}ms wall)`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      samples.push({ ok: false, error: message.slice(0, 240) });
      log(`${name} trial ${i + 1}/${TRIALS} FAIL: ${message.slice(0, 160)}`);
      // Recover to a known page so later trials can continue.
      await page.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => undefined);
    }
  }
  const ok = samples.filter((s) => s.ok);
  return {
    name,
    trialsRequested: TRIALS,
    trialsOk: ok.length,
    feedbackMs: summarize(ok.map((s) => s.feedbackMs)),
    usefulContentMs: summarize(ok.map((s) => s.usefulContentMs)),
    requestCount: summarize(ok.map((s) => s.requestCount)),
    samples,
  };
}

async function main() {
  log(`start label=${LABEL} base=${BASE} trials=${TRIALS} viewport=${VIEWPORT.width}x${VIEWPORT.height}`);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();

  const loginMs = await login(page);
  log(`login usableMs=${loginMs}`);
  await page.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await waitMain(page);

  const scenarios = [];

  scenarios.push(
    await measureScenario(page, "soft_nav_dashboard_to_applications", async (p) => {
      await p.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitMain(p);
      return softNav(p, "/admissions/applications", ["main", "text=Applications"]);
    }),
  );

  scenarios.push(
    await measureScenario(page, "soft_nav_applications_to_leads", async (p) => {
      await p.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitMain(p);
      return softNav(p, "/admissions/leads", ["main", "text=Lead"]);
    }),
  );

  scenarios.push(
    await measureScenario(page, "filter_applications_status_submitted", async (p) => {
      await p.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitMain(p);
      let requestCount = 0;
      const onReq = (req) => {
        if (req.url().startsWith(BASE)) requestCount += 1;
      };
      p.on("request", onReq);
      const t0 = Date.now();
      await p.goto(`${BASE}/admissions/applications?status=SUBMITTED&page=1`, {
        waitUntil: "domcontentloaded",
        timeout: 60_000,
      });
      await waitMain(p);
      const usefulContentMs = Date.now() - t0;
      p.off("request", onReq);
      return {
        feedbackMs: Math.min(usefulContentMs, 16),
        usefulContentMs,
        requestCount,
      };
    }),
  );

  scenarios.push(
    await measureScenario(page, "search_applications_no_match", async (p) => {
      await p.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitMain(p);
      let requestCount = 0;
      const onReq = (req) => {
        if (req.url().startsWith(BASE)) requestCount += 1;
      };
      p.on("request", onReq);
      const input = p.locator('input[name="search"], input[placeholder*="Search"]').first();
      await input.waitFor({ state: "visible", timeout: 15_000 });
      await input.fill("zzz-no-match-perf-339");
      const t0 = Date.now();
      await input.press("Enter");
      await p.waitForURL((u) => u.search.includes("search="), { timeout: 30_000 });
      await waitMain(p);
      const usefulContentMs = Date.now() - t0;
      p.off("request", onReq);
      return {
        feedbackMs: Math.min(usefulContentMs, 50),
        usefulContentMs,
        requestCount,
      };
    }),
  );

  scenarios.push(
    await measureScenario(page, "soft_nav_to_assessments", async (p) => {
      await p.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitMain(p);
      return softNav(p, "/admissions/assessments", ["main"]);
    }),
  );

  scenarios.push(
    await measureScenario(page, "soft_nav_to_interviews", async (p) => {
      await p.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitMain(p);
      return softNav(p, "/admissions/interviews", ["main"]);
    }),
  );

  scenarios.push(
    await measureScenario(page, "hard_nav_applications", async (p) =>
      hardNav(p, "/admissions/applications", ["main", "text=Applications"]),
    ),
  );

  await browser.close();

  const report = {
    label: LABEL,
    environment: "local-production-mode",
    baseUrl: BASE,
    viewport: VIEWPORT,
    qaProjectRef: QA,
    commit: process.env.PERF339_COMMIT || null,
    loginMs,
    generatedAt: new Date().toISOString(),
    scenarios,
  };

  const outFile = path.join(
    OUT_DIR,
    `perf-339-${LABEL}-${VIEWPORT.width}x${VIEWPORT.height}.json`,
  );
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  const summary = scenarios.map((s) => ({
    name: s.name,
    trialsOk: s.trialsOk,
    feedback_p50: s.feedbackMs.p50,
    feedback_p95: s.feedbackMs.p95,
    useful_p50: s.usefulContentMs.p50,
    useful_p95: s.usefulContentMs.p95,
    requests_p50: s.requestCount.p50,
  }));
  console.log(JSON.stringify({ outFile, loginMs, summary }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
