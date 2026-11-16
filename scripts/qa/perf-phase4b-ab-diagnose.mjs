/**
 * Phase 4B A/B soft-nav diagnostic — request inflation + timing split.
 * Distinguishes document (hard) vs RSC/fetch (soft) navigation.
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
const LABEL = process.env.PERF339_LABEL || "diag";
const TRIALS = Math.max(1, Number(process.env.PERF339_TRIALS || 5));
const TARGET = process.env.PERF4B_TARGET || "/admissions/assessments";
const VIEWPORT = { width: 1440, height: 900 };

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
if (!url.includes(QA) || url.includes(PROD)) {
  throw new Error("REFUSED: measurement requires QA Supabase only.");
}
const email = logins.QA_ADMISSIONS_ADMIN_EMAIL;
const password = logins.QA_ADMISSIONS_ADMIN_PASSWORD;
if (!email || !password) throw new Error("REFUSED: QA admissions login env missing.");

function log(msg) {
  console.error(`[perf4b-diag] ${msg}`);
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

async function softNavProbe(page, hrefContains) {
  await page.goto(`${BASE}/admissions/dashboard`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("nav, main", { timeout: 45_000 });

  const visibleCount = await page
    .locator(`a[href*="${hrefContains}"]`)
    .filter({ visible: true })
    .count();
  const attachedCount = await page.locator(`a[href*="${hrefContains}"]`).count();

  const requests = [];
  const onReq = (req) => {
    if (!req.url().startsWith(BASE)) return;
    requests.push({
      type: req.resourceType(),
      method: req.method(),
      url: req.url().replace(BASE, ""),
      at: Date.now(),
    });
  };
  page.on("request", onReq);

  const t0 = Date.now();
  let urlMs = null;
  let usefulMs = null;
  const mode = visibleCount > 0 ? "visible-dom-click" : "uninert-dom-click";

  const attached = page.locator(`a[href*="${hrefContains}"]`).first();
  await attached.waitFor({ state: "attached", timeout: 15_000 });

  // Prefer a real DOM click after clearing accordion inert/hidden so Next Link
  // soft-nav runs. Avoid Playwright "force" clicks that can miss React handlers
  // when a collapsed group wrapper intercepts pointer events.
  const clicked = await page.evaluate((part) => {
    const anchors = Array.from(document.querySelectorAll("a[href]"));
    const match = anchors.find((a) => {
      const href = a.getAttribute("href") || "";
      return href === part || href.startsWith(`${part}?`) || href.startsWith(`${part}/`);
    });
    if (!match) return false;
    let node = match;
    while (node && node !== document.body) {
      if (node instanceof HTMLElement) {
        node.removeAttribute("inert");
        node.removeAttribute("hidden");
        node.classList.remove("hidden");
        if (node.style.display === "none") node.style.display = "";
        if (node.style.visibility === "hidden") node.style.visibility = "visible";
        const collapsedToggle = node.querySelector?.("button[aria-expanded='false']");
        if (collapsedToggle instanceof HTMLElement) collapsedToggle.click();
      }
      node = node.parentElement;
    }
    if (match instanceof HTMLElement) match.click();
    return true;
  }, hrefContains);
  if (!clicked) throw new Error(`No exact/prefix anchor for ${hrefContains}`);

  await page.waitForURL((u) => u.pathname.includes(hrefContains), { timeout: 45_000 });
  urlMs = Date.now() - t0;
  // Useful content: wait for Assessments chrome text OR main; do not treat shell-only main as done.
  await Promise.race([
    page.waitForSelector("text=Assessment", { timeout: 45_000 }),
    page.waitForSelector("text=Loading Assessments", { timeout: 45_000 }),
  ]).catch(() => undefined);
  // Prefer leaving the loading skeleton before sampling useful content.
  await page
    .waitForFunction(() => !document.body?.innerText?.includes("Loading Assessments"), {
      timeout: 45_000,
    })
    .catch(() => undefined);
  usefulMs = Date.now() - t0;
  // Allow in-flight RSC/fetch to settle briefly for classification.
  await page.waitForTimeout(750);
  page.off("request", onReq);

  const byType = {};
  for (const r of requests) byType[r.type] = (byType[r.type] || 0) + 1;
  const docs = requests.filter((r) => r.type === "document");
  const rscLike = requests.filter(
    (r) =>
      r.type === "fetch" ||
      r.type === "xhr" ||
      r.url.includes("_rsc") ||
      r.url.includes("?_rsc") ||
      (r.method === "GET" && r.type === "other"),
  );

  return {
    ok: true,
    mode,
    visibleCount,
    attachedCount,
    urlMs,
    usefulMs,
    requestCount: requests.length,
    documentCount: docs.length,
    rscLikeCount: rscLike.length,
    byType,
    documentUrls: docs.map((d) => d.url).slice(0, 8),
    sampleUrls: requests.slice(0, 20).map((r) => `${r.type}:${r.url}`),
  };
}

async function hardNavProbe(page, pathName) {
  const requests = [];
  const onReq = (req) => {
    if (!req.url().startsWith(BASE)) return;
    requests.push({ type: req.resourceType(), url: req.url().replace(BASE, "") });
  };
  page.on("request", onReq);
  const t0 = Date.now();
  await page.goto(`${BASE}${pathName}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("main, nav", { timeout: 45_000 });
  const usefulMs = Date.now() - t0;
  await page.waitForTimeout(500);
  page.off("request", onReq);
  const byType = {};
  for (const r of requests) byType[r.type] = (byType[r.type] || 0) + 1;
  return {
    ok: true,
    usefulMs,
    requestCount: requests.length,
    documentCount: requests.filter((r) => r.type === "document").length,
    byType,
  };
}

async function main() {
  log(`start label=${LABEL} base=${BASE} target=${TARGET} trials=${TRIALS}`);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: VIEWPORT });
  await login(page);

  const softSamples = [];
  for (let i = 0; i < TRIALS; i += 1) {
    const sample = await softNavProbe(page, TARGET);
    softSamples.push(sample);
    log(
      `soft ${i + 1}/${TRIALS} mode=${sample.mode} url=${sample.urlMs}ms useful=${sample.usefulMs}ms req=${sample.requestCount} docs=${sample.documentCount} visible=${sample.visibleCount}`,
    );
  }

  const hardSamples = [];
  for (let i = 0; i < Math.min(3, TRIALS); i += 1) {
    const sample = await hardNavProbe(page, TARGET);
    hardSamples.push(sample);
    log(`hard ${i + 1} useful=${sample.usefulMs}ms req=${sample.requestCount} docs=${sample.documentCount}`);
  }

  await browser.close();

  const report = {
    label: LABEL,
    baseUrl: BASE,
    target: TARGET,
    viewport: VIEWPORT,
    qaProjectRef: QA,
    generatedAt: new Date().toISOString(),
    soft: {
      trials: softSamples.length,
      urlMs: summarize(softSamples.map((s) => s.urlMs)),
      usefulMs: summarize(softSamples.map((s) => s.usefulMs)),
      requestCount: summarize(softSamples.map((s) => s.requestCount)),
      documentCount: summarize(softSamples.map((s) => s.documentCount)),
      modes: softSamples.map((s) => s.mode),
      visibleCounts: softSamples.map((s) => s.visibleCount),
      first: softSamples[0],
      samples: softSamples,
    },
    hard: {
      trials: hardSamples.length,
      usefulMs: summarize(hardSamples.map((s) => s.usefulMs)),
      requestCount: summarize(hardSamples.map((s) => s.requestCount)),
      documentCount: summarize(hardSamples.map((s) => s.documentCount)),
      samples: hardSamples,
    },
  };

  const outDir = path.join(ROOT, "docs/performance/evidence");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `perf-phase4b-diag-${LABEL}.json`);
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ outFile, soft: report.soft, hard: report.hard }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
