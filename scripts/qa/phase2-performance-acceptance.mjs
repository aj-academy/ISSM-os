/**
 * Phase 2 performance acceptance — QA only (wfjfqrhrvfxhtehipnwv).
 * Local next start harness. No Production, no migrations, no sends.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = "D:\\ISSM ADMISSION\\ISSM-os-p0-performance-qa";
const PARENT = "D:\\ISSM ADMISSION\\ISSM-os";
const OUT = "D:\\ISSM ADMISSION\\ISSM-PERFORMANCE-PHASE2-2026-11-12\\evidence";
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const BASE = process.env.PHASE2_BASE || "http://127.0.0.1:3320";
const LOGIN_SAMPLES = Number(process.env.PHASE2_LOGIN_SAMPLES || 10);
const WARM_NAV_SAMPLES = Number(process.env.PHASE2_WARM_NAV_SAMPLES || 30);
const COLD_NAV_SAMPLES = Number(process.env.PHASE2_COLD_NAV_SAMPLES || 5);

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
if (!url.includes(QA) || url.includes(PROD)) {
  throw new Error("REFUSED non-QA supabase URL host");
}
if ((logins.ISSM_QA_PROJECT_REF || storage.ISSM_QA_PROJECT_REF) !== QA) {
  throw new Error("REFUSED QA project ref mismatch");
}

fs.mkdirSync(OUT, { recursive: true });

function pct(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

function stats(values) {
  if (!values.length) return { n: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    n: sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean: Math.round(sum / sorted.length),
    p50: pct(sorted, 50),
    p75: pct(sorted, 75),
    p95: pct(sorted, 95),
  };
}

async function loginOnce(page, email, password, loginPath = "/admissions/login") {
  const stages = {};
  const t0 = Date.now();
  await page.goto(`${BASE}${loginPath}`, { waitUntil: "domcontentloaded" });
  stages.loginPageMs = Date.now() - t0;
  stages.loginPath = loginPath;
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"], input[name="password"]').first().fill(password);
  const tSubmit = Date.now();
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 90_000 }).catch(() => null),
    page.locator('button[type="submit"]').first().click(),
  ]);
  stages.redirectMs = Date.now() - tSubmit;
  const usable = await Promise.race([
    page
      .waitForSelector("nav, .issm-shell, main, [role='main']", { timeout: 90_000 })
      .then(() => true),
    page
      .waitForURL(/access-pending|unauthorized|modules\/denied/, { timeout: 90_000 })
      .then(() => false),
  ]).catch(() => false);
  stages.usableMs = Date.now() - t0;
  stages.usable = usable;
  stages.url = page.url();
  return stages;
}

async function measureApplications(page, { viaNav, waitAnalytics = false }) {
  const t0 = Date.now();
  let clickFeedbackMs = null;
  if (viaNav) {
    const link = page.locator('a.issm-nav-btn[href*="/admissions/applications"]').first();
    if (!(await link.isVisible().catch(() => false))) {
      const groupToggle = page.getByRole("button", { name: /Admissions Process/i }).first();
      if (await groupToggle.isVisible().catch(() => false)) {
        await groupToggle.click();
        await page.waitForTimeout(150);
      }
    }
    const tClick = Date.now();
    if (await link.isVisible().catch(() => false)) {
      await link.click({ timeout: 5_000 });
      const pending = await page
        .locator(".issm-nav-btn-pending, a[aria-busy='true']")
        .first()
        .waitFor({ timeout: 500 })
        .then(() => true)
        .catch(() => false);
      if (pending) clickFeedbackMs = Date.now() - tClick;
    } else {
      // Explicit hard-nav fallback — do not burn 15s waiting for a collapsed accordion link.
      await page.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded" });
    }
  } else {
    await page.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded" });
  }

  // Require Applications URL before measuring table — otherwise Lead Desk's table
  // matches immediately and under-reports soft-nav FMP (~400ms false PASS).
  await page
    .waitForURL((u) => u.pathname.includes("/admissions/applications"), {
      timeout: 90_000,
    })
    .catch(() => null);
  await page
    .waitForSelector("table, [data-testid='applications-table'], .issm-page, main", {
      timeout: 90_000,
    })
    .catch(() => null);
  const listReady = await page
    .locator("table thead")
    .first()
    .waitFor({ timeout: 90_000 })
    .then(() => true)
    .catch(() => false);
  const listFmpMs = Date.now() - t0;

  let analyticsDone = false;
  let analyticsMs = null;
  if (waitAnalytics) {
    // Match analytics card labels only — avoid table status "Confirmed".
    analyticsDone = await page
      .getByText("Active in journey", { exact: true })
      .first()
      .waitFor({ timeout: 90_000 })
      .then(() => true)
      .catch(() => false);
    if (!analyticsDone) {
      analyticsDone = await page
        .getByText("Applications analytics could not be loaded")
        .first()
        .waitFor({ timeout: 5_000 })
        .then(() => true)
        .catch(() => false);
    }
    analyticsMs = Date.now() - t0;
  }

  return {
    viaNav,
    clickFeedbackMs,
    listReady,
    listFmpMs,
    analyticsDone,
    analyticsMs,
    url: page.url(),
  };
}

async function measureWarmNav(page, href, label) {
  const t0 = Date.now();
  const tClick = Date.now();
  await page.locator(`a[href="${href}"]`).first().click({ timeout: 15_000 }).catch(async () => {
    await page.goto(`${BASE}${href}`, { waitUntil: "domcontentloaded" });
  });
  const pendingSeen = await page
    .locator(".issm-nav-btn-pending, a[aria-busy='true']")
    .first()
    .waitFor({ timeout: 400 })
    .then(() => true)
    .catch(() => false);
  const clickFeedbackMs = pendingSeen ? Date.now() - tClick : null;
  await page
    .waitForSelector("main, .issm-shell, table, .issm-page, [role='main']", { timeout: 90_000 })
    .catch(() => null);
  const firstMeaningfulMs = Date.now() - t0;
  return { label, href, pendingSeen, clickFeedbackMs, firstMeaningfulMs, url: page.url() };
}

const roles = [
  {
    key: "admissions_admin",
    email: logins.QA_ADMISSIONS_ADMIN_EMAIL,
    password: logins.QA_ADMISSIONS_ADMIN_PASSWORD,
  },
  {
    key: "admissions_manager",
    email: logins.QA_ADMISSIONS_MANAGER_EMAIL,
    password: logins.QA_ADMISSIONS_MANAGER_PASSWORD,
  },
  {
    key: "admissions_officer",
    email: logins.QA_ADMISSIONS_OFFICER_EMAIL,
    password: logins.QA_ADMISSIONS_OFFICER_PASSWORD,
  },
];

for (const role of roles) {
  if (!role.email || !role.password) {
    throw new Error(`Missing QA login for ${role.key}`);
  }
}

const report = {
  sha: null,
  base: BASE,
  qa_ref: QA,
  harness: "local-next-start-against-QA",
  started_at: new Date().toISOString(),
  hardware: {
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus()?.length,
    totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
  },
  sample_plan: {
    login_per_role: LOGIN_SAMPLES,
    warm_nav_applications: WARM_NAV_SAMPLES,
    cold_nav_applications: COLD_NAV_SAMPLES,
  },
  baseline_pr332: {
    admissions_admin_login_ms: 9702,
    applications_fmp_ms_samples: [21565, 21667, 22097],
  },
  logins: {},
  applications: {},
  warm_nav: {},
  targets: {
    login_usable_p95_ms: 5000,
    warm_nav_p75_ms: 1500,
    warm_nav_p95_ms: 3000,
    click_feedback_ms: 200,
  },
  verdicts: {},
};

async function main() {
  const { execSync } = await import("node:child_process");
  report.sha = execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();

  const browser = await chromium.launch({ headless: true });

  // --- Login samples (cold-ish: new context each time) ---
  for (const role of roles) {
    const samples = [];
    for (let i = 0; i < LOGIN_SAMPLES; i++) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const result = await loginOnce(page, role.email, role.password, "/admissions/login");
      samples.push(result);
      await context.close();
      process.stdout.write(`[login ${role.key} ${i + 1}/${LOGIN_SAMPLES}] usable=${result.usableMs}ms\n`);
    }
    const usable = samples.map((s) => s.usableMs);
    report.logins[role.key] = {
      email: role.email,
      login_path: "/admissions/login",
      samples,
      usable: stats(usable),
    };
  }

  // SMART /login parity samples vs PR #332 baseline (admin only).
  {
    const admin = roles[0];
    const smartSamples = [];
    const smartN = Math.min(5, LOGIN_SAMPLES);
    for (let i = 0; i < smartN; i++) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const result = await loginOnce(page, admin.email, admin.password, "/login");
      smartSamples.push(result);
      await context.close();
      process.stdout.write(`[login smart-admin ${i + 1}/${smartN}] usable=${result.usableMs}ms\n`);
    }
    report.logins.admissions_admin_smart = {
      email: admin.email,
      login_path: "/login",
      samples: smartSamples,
      usable: stats(smartSamples.map((s) => s.usableMs)),
    };
  }

  // --- Applications warm/cold for admin (primary journey) ---
  {
    const admin = roles[0];
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await loginOnce(page, admin.email, admin.password);
    // Warm shell on Lead Desk first
    await page.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main, .issm-shell", { timeout: 60_000 }).catch(() => null);

    const warm = [];
    for (let i = 0; i < WARM_NAV_SAMPLES; i++) {
      await page.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main, .issm-shell", { timeout: 60_000 }).catch(() => null);
      const waitAnalytics = i < 3;
      const m = await measureApplications(page, { viaNav: true, waitAnalytics });
      warm.push(m);
      process.stdout.write(
        `[apps warm ${i + 1}/${WARM_NAV_SAMPLES}] listFmp=${m.listFmpMs} analytics=${m.analyticsMs ?? "skip"}\n`,
      );
    }

    const cold = [];
    for (let i = 0; i < COLD_NAV_SAMPLES; i++) {
      await context.clearCookies();
      await loginOnce(page, admin.email, admin.password);
      const m = await measureApplications(page, {
        viaNav: false,
        waitAnalytics: i < 2,
      });
      cold.push(m);
      process.stdout.write(
        `[apps cold ${i + 1}/${COLD_NAV_SAMPLES}] listFmp=${m.listFmpMs} analytics=${m.analyticsMs ?? "skip"}\n`,
      );
    }

    const warmAnalytics = warm.map((s) => s.analyticsMs).filter((v) => v != null);
    const coldAnalytics = cold.map((s) => s.analyticsMs).filter((v) => v != null);
    report.applications = {
      role: admin.key,
      warm: {
        samples: warm,
        listFmp: stats(warm.map((s) => s.listFmpMs)),
        analytics: stats(warmAnalytics),
        clickFeedback: stats(warm.map((s) => s.clickFeedbackMs).filter((v) => v != null)),
      },
      cold: {
        samples: cold,
        listFmp: stats(cold.map((s) => s.listFmpMs)),
        analytics: stats(coldAnalytics),
      },
    };

    // Mixed warm nav Lead Desk + Command Center + Applications (subset)
    const navSamples = { LeadDesk: [], CommandCenter: [], Applications: [] };
    await loginOnce(page, admin.email, admin.password);
    for (let i = 0; i < Math.min(10, WARM_NAV_SAMPLES); i++) {
      for (const [label, href] of [
        ["CommandCenter", "/admissions/dashboard"],
        ["LeadDesk", "/admissions/leads"],
        ["Applications", "/admissions/applications"],
      ]) {
        if (label === "Applications") {
          await page.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
          const m = await measureApplications(page, { viaNav: true });
          navSamples.Applications.push({
            firstMeaningfulMs: m.listFmpMs,
            clickFeedbackMs: m.clickFeedbackMs,
            pendingSeen: m.clickFeedbackMs != null,
          });
        } else {
          const m = await measureWarmNav(page, href, label);
          navSamples[label].push(m);
        }
      }
      process.stdout.write(`[mixed warm cycle ${i + 1}]\n`);
    }
    report.warm_nav = Object.fromEntries(
      Object.entries(navSamples).map(([k, samples]) => [
        k,
        {
          samples,
          firstMeaningful: stats(samples.map((s) => s.firstMeaningfulMs)),
          clickFeedback: stats(
            samples.map((s) => s.clickFeedbackMs).filter((v) => v != null),
          ),
        },
      ]),
    );

    await context.close();
  }

  // Dual-browser same account smoke
  {
    const admin = roles[0];
    const c1 = await browser.newContext();
    const c2 = await browser.newContext();
    const p1 = await c1.newPage();
    const p2 = await c2.newPage();
    const a = await loginOnce(p1, admin.email, admin.password);
    const b = await loginOnce(p2, admin.email, admin.password);
    await p1.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
    await p2.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded" });
    const t1 = await p1.locator("main, .issm-shell").first().isVisible().catch(() => false);
    const t2 = await p2.locator("main, .issm-shell").first().isVisible().catch(() => false);
    report.dual_browser = {
      session_a_usable: a.usable,
      session_b_usable: b.usable,
      both_visible: t1 && t2,
    };
    await c1.close();
    await c2.close();
  }

  const loginP95 = pct(
    ["admissions_admin", "admissions_manager", "admissions_officer"].flatMap(
      (key) => (report.logins[key]?.samples ?? []).map((s) => s.usableMs),
    ),
    95,
  );
  const appsWarmP75 = report.applications.warm?.listFmp?.p75 ?? null;
  const appsWarmP95 = report.applications.warm?.listFmp?.p95 ?? null;
  const clickP95 = report.applications.warm?.clickFeedback?.p95 ?? null;

  report.verdicts = {
    login_usable_p95: {
      value: loginP95,
      target: 5000,
      pass: loginP95 != null && loginP95 <= 5000,
    },
    applications_warm_list_fmp_p75: {
      value: appsWarmP75,
      target: 1500,
      pass: appsWarmP75 != null && appsWarmP75 <= 1500,
    },
    applications_warm_list_fmp_p95: {
      value: appsWarmP95,
      target: 3000,
      pass: appsWarmP95 != null && appsWarmP95 <= 3000,
    },
    click_feedback_p95: {
      value: clickP95,
      target: 200,
      pass: clickP95 == null ? null : clickP95 <= 200,
    },
    dual_browser: report.dual_browser?.both_visible === true,
  };

  report.finished_at = new Date().toISOString();
  const outFile = path.join(OUT, "phase2-report.json");
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log("WROTE", outFile);
  console.log(JSON.stringify(report.verdicts, null, 2));

  await browser.close();
  const failed =
    !report.verdicts.login_usable_p95.pass ||
    !report.verdicts.applications_warm_list_fmp_p75.pass ||
    !report.verdicts.applications_warm_list_fmp_p95.pass;
  process.exit(failed ? 2 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
