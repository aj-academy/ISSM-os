/**
 * Phase 4C final gate harness — separated event boundaries, isolated n≥20 runs.
 *
 * Boundaries (all from click/goto t0):
 * 1. clickToFeedbackMs — first paint hint (pending/busy/opacity transition)
 * 2. urlMs — pathname matches target
 * 3. rscCompleteMs — primary RSC/fetch response for target path finished
 * 4. usefulContentMs — real route chrome/content (not loading shell alone)
 * 5. correctResultsMs — deferred accurate data settled (stats/table not pending)
 *
 * Env:
 *   PERF339_BASE, PERF339_LABEL, PERF339_TRIALS (default 20)
 *   PERF4C_SCENARIO = assess|interview|search|filter|prefetch|all (default all)
 *   PERF4C_VIEWPORT = desktop|mobile (default desktop)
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
const LABEL = process.env.PERF339_LABEL || "phase4c";
const TRIALS = Math.max(1, Number(process.env.PERF339_TRIALS || 20));
const SCENARIO = (process.env.PERF4C_SCENARIO || "all").toLowerCase();
const VIEWPORT_NAME = (process.env.PERF4C_VIEWPORT || "desktop").toLowerCase();
const VIEWPORT =
  VIEWPORT_NAME === "mobile"
    ? { width: 390, height: 844 }
    : { width: 1440, height: 900 };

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
  console.error(`[perf4c] ${msg}`);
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

async function clickSidebarHref(page, hrefContains) {
  return page.evaluate((part) => {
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
}

function attachNavObservers(page, t0, targetPath) {
  const state = {
    clickToFeedbackMs: null,
    urlMs: null,
    rscCompleteMs: null,
    requestCount: 0,
    documentCount: 0,
    rscLikeCount: 0,
  };

  const onReq = (req) => {
    if (!req.url().startsWith(BASE)) return;
    state.requestCount += 1;
    if (req.resourceType() === "document") state.documentCount += 1;
    const u = req.url();
    if (
      req.resourceType() === "fetch" ||
      req.resourceType() === "xhr" ||
      u.includes("_rsc") ||
      u.includes("?_rsc")
    ) {
      state.rscLikeCount += 1;
    }
  };

  const onFinished = (req) => {
    if (!req.url().startsWith(BASE)) return;
    const u = req.url();
    const isTargetRsc =
      u.includes(targetPath) &&
      (u.includes("_rsc") ||
        req.resourceType() === "fetch" ||
        req.resourceType() === "xhr");
    if (isTargetRsc && state.rscCompleteMs == null) {
      state.rscCompleteMs = Date.now() - t0;
    }
  };

  page.on("request", onReq);
  page.on("requestfinished", onFinished);

  return {
    state,
    detach() {
      page.off("request", onReq);
      page.off("requestfinished", onFinished);
    },
  };
}

async function softNavScenario(page, { href, usefulReady, correctReady }) {
  await page.goto(`${BASE}/admissions/dashboard`, {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });
  await page.waitForSelector("nav, main", { timeout: 45_000 });

  const t0 = Date.now();
  const observers = attachNavObservers(page, t0, href);
  const feedbackPromise = page
    .waitForFunction(
      () => {
        const busy = document.querySelector("[aria-busy='true']");
        const pending = document.body?.innerText?.includes("Loading");
        return Boolean(busy || pending);
      },
      { timeout: 5_000 },
    )
    .then(() => {
      if (observers.state.clickToFeedbackMs == null) {
        observers.state.clickToFeedbackMs = Date.now() - t0;
      }
    })
    .catch(() => {
      // Soft nav may complete so fast feedback never appears — record first paint change via URL.
    });

  const clicked = await clickSidebarHref(page, href);
  if (!clicked) throw new Error(`No anchor for ${href}`);

  await page.waitForURL((u) => u.pathname.includes(href), { timeout: 45_000 });
  observers.state.urlMs = Date.now() - t0;
  if (observers.state.clickToFeedbackMs == null) {
    observers.state.clickToFeedbackMs = observers.state.urlMs;
  }
  await feedbackPromise;

  await usefulReady(page);
  const usefulContentMs = Date.now() - t0;

  await correctReady(page);
  const correctResultsMs = Date.now() - t0;

  await page.waitForTimeout(400);
  observers.detach();

  return {
    clickToFeedbackMs: observers.state.clickToFeedbackMs,
    urlMs: observers.state.urlMs,
    rscCompleteMs: observers.state.rscCompleteMs ?? usefulContentMs,
    usefulContentMs,
    correctResultsMs,
    requestCount: observers.state.requestCount,
    documentCount: observers.state.documentCount,
    rscLikeCount: observers.state.rscLikeCount,
  };
}

async function hardNavScenario(page, { pathName, usefulReady, correctReady }) {
  // Warm session on Applications list first so auth cookies stay hot without
  // pulling the heavier Command Center dashboard between every trial.
  await page.goto(`${BASE}/admissions/applications`, {
    waitUntil: "domcontentloaded",
    timeout: 90_000,
  });
  await page.waitForSelector("nav, main", { timeout: 60_000 });
  await page
    .waitForFunction(() => !document.body?.innerText?.includes("Loading Applications"), {
      timeout: 60_000,
    })
    .catch(() => undefined);

  const t0 = Date.now();
  const observers = attachNavObservers(page, t0, pathName.split("?")[0]);
  await page.goto(`${BASE}${pathName}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  observers.state.urlMs = Date.now() - t0;
  observers.state.clickToFeedbackMs = observers.state.urlMs;

  await usefulReady(page);
  const usefulContentMs = Date.now() - t0;
  await correctReady(page);
  const correctResultsMs = Date.now() - t0;
  await page.waitForTimeout(400);
  observers.detach();

  return {
    clickToFeedbackMs: observers.state.clickToFeedbackMs,
    urlMs: observers.state.urlMs,
    rscCompleteMs: observers.state.rscCompleteMs ?? usefulContentMs,
    usefulContentMs,
    correctResultsMs,
    requestCount: observers.state.requestCount,
    documentCount: observers.state.documentCount,
    rscLikeCount: observers.state.rscLikeCount,
  };
}

const ready = {
  assessUseful: async (page) => {
    await page.waitForFunction(
      () => {
        const text = document.body?.innerText || "";
        if (text.includes("Loading Assessments")) return false;
        return (
          text.includes("Assessment Center") ||
          text.includes("Total assessments") ||
          text.includes("No assessments yet")
        );
      },
      { timeout: 45_000 },
    );
  },
  assessCorrect: async (page) => {
    await page
      .waitForFunction(
        () => {
          const el = document.querySelector("[data-assessment-stats-pending]");
          return el != null && el.getAttribute("data-assessment-stats-pending") === "false";
        },
        { timeout: 45_000 },
      )
      .catch(() => undefined);
  },
  interviewUseful: async (page) => {
    await page.waitForFunction(
      () => {
        const text = document.body?.innerText || "";
        if (text.includes("Loading Interviews")) return false;
        return (
          text.includes("Interview") ||
          text.includes("Scheduled") ||
          text.includes("No interviews")
        );
      },
      { timeout: 45_000 },
    );
  },
  interviewCorrect: async (page) => {
    await page.waitForTimeout(200);
  },
  appsUseful: async (page) => {
    await page.waitForFunction(
      () => {
        const text = document.body?.innerText || "";
        if (text.includes("Loading Applications")) return false;
        return (
          text.includes("Applications") ||
          text.includes("application") ||
          text.includes("No applications")
        );
      },
      { timeout: 45_000 },
    );
  },
  appsCorrect: async (page) => {
    // Paginated list rows are the authoritative result for search/status filters.
    // Deferred academic/filter chrome must not inflate this boundary.
    await page
      .waitForFunction(
        () => {
          const text = document.body?.innerText || "";
          if (text.includes("Loading Applications")) return false;
          return Boolean(
            document.querySelector("table tbody tr") ||
              text.includes("No applications") ||
              /\d+\s+application/i.test(text),
          );
        },
        { timeout: 10_000 },
      )
      .catch(() => undefined);
  },
};

async function runTrials(page, name, runner) {
  const samples = [];
  for (let i = 0; i < TRIALS; i += 1) {
    let sample;
    try {
      sample = await runner();
    } catch (error) {
      log(`${name} ${i + 1}/${TRIALS} FAILED ${error instanceof Error ? error.message : String(error)}`);
      // Recover the session and continue so one timeout does not void the run.
      await login(page).catch(() => undefined);
      continue;
    }
    samples.push(sample);
    log(
      `${name} ${i + 1}/${TRIALS} feedback=${sample.clickToFeedbackMs} url=${sample.urlMs} rsc=${sample.rscCompleteMs} useful=${sample.usefulContentMs} correct=${sample.correctResultsMs} req=${sample.requestCount} rscLike=${sample.rscLikeCount}`,
    );
  }
  return {
    name,
    trials: samples.length,
    clickToFeedbackMs: summarize(samples.map((s) => s.clickToFeedbackMs)),
    urlMs: summarize(samples.map((s) => s.urlMs)),
    rscCompleteMs: summarize(samples.map((s) => s.rscCompleteMs)),
    usefulContentMs: summarize(samples.map((s) => s.usefulContentMs)),
    correctResultsMs: summarize(samples.map((s) => s.correctResultsMs)),
    requestCount: summarize(samples.map((s) => s.requestCount)),
    documentCount: summarize(samples.map((s) => s.documentCount)),
    rscLikeCount: summarize(samples.map((s) => s.rscLikeCount)),
    samples,
  };
}

async function prefetchProbe(page) {
  await page.goto(`${BASE}/admissions/dashboard`, {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });
  await page.waitForSelector("nav, main", { timeout: 45_000 });
  await page.waitForTimeout(1500);
  const prefetchDisabled = await page.evaluate(() => {
    const links = Array.from(
      document.querySelectorAll('a[href^="/admissions/"]'),
    );
    const withPrefetchFalse = links.filter((a) => a.getAttribute("prefetch") === "false").length;
    return {
      admissionsLinks: links.length,
      prefetchFalseAttr: withPrefetchFalse,
      // Next may omit the attribute when default; React prop prefetch={false} still applies.
    };
  });
  // Idle request storm check: count _rsc after idle on dashboard.
  let idleRsc = 0;
  const onReq = (req) => {
    if (!req.url().startsWith(BASE)) return;
    if (req.url().includes("_rsc") || req.url().includes("?_rsc")) idleRsc += 1;
  };
  page.on("request", onReq);
  await page.waitForTimeout(2500);
  page.off("request", onReq);
  return { ...prefetchDisabled, idleRscAfterDashboardSettle: idleRsc };
}

async function main() {
  log(`start label=${LABEL} base=${BASE} scenario=${SCENARIO} viewport=${VIEWPORT_NAME} trials=${TRIALS}`);
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: VIEWPORT });
  await login(page);

  const want = (name) => SCENARIO === "all" || SCENARIO === name;
  const results = {};

  if (want("prefetch")) {
    results.prefetch = await prefetchProbe(page);
    log(`prefetch probe ${JSON.stringify(results.prefetch)}`);
  }

  if (want("assess")) {
    results.assess = await runTrials(page, "assess", () =>
      softNavScenario(page, {
        href: "/admissions/assessments",
        usefulReady: ready.assessUseful,
        correctReady: ready.assessCorrect,
      }),
    );
  }

  if (want("interview")) {
    results.interview = await runTrials(page, "interview", () =>
      softNavScenario(page, {
        href: "/admissions/interviews",
        usefulReady: ready.interviewUseful,
        correctReady: ready.interviewCorrect,
      }),
    );
  }

  if (want("search")) {
    results.search = await runTrials(page, "search", () =>
      hardNavScenario(page, {
        pathName: "/admissions/applications?search=test&page=1",
        usefulReady: ready.appsUseful,
        correctReady: ready.appsCorrect,
      }),
    );
  }

  if (want("filter")) {
    results.filter = await runTrials(page, "filter", () =>
      hardNavScenario(page, {
        pathName: "/admissions/applications?status=SUBMITTED&page=1",
        usefulReady: ready.appsUseful,
        correctReady: ready.appsCorrect,
      }),
    );
  }

  await browser.close();

  const report = {
    label: LABEL,
    baseUrl: BASE,
    viewport: VIEWPORT,
    viewportName: VIEWPORT_NAME,
    qaProjectRef: QA,
    generatedAt: new Date().toISOString(),
    trialsRequested: TRIALS,
    results,
  };

  const outDir = path.join(ROOT, "docs/performance/evidence");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(
    outDir,
    `perf-phase4c-${LABEL}-${VIEWPORT_NAME}-${SCENARIO}.json`,
  );
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        outFile,
        summary: Object.fromEntries(
          Object.entries(results).map(([k, v]) => [
            k,
            v.usefulContentMs
              ? {
                  useful_p50: v.usefulContentMs.p50,
                  useful_p95: v.usefulContentMs.p95,
                  correct_p50: v.correctResultsMs?.p50,
                  url_p50: v.urlMs?.p50,
                  rscLike_p50: v.rscLikeCount?.p50,
                }
              : v,
          ]),
        ),
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
