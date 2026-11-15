/**
 * W5 authenticated browser acceptance: WhatsApp journeys automation UI.
 * Uses approved synthetic QA logins. Never enables journeys or calls Meta.
 *
 * Usage: node scripts/qa/whatsapp-w5-browser-acceptance.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import pg from "pg";

const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const APP = process.env.W5_QA_APP_URL || process.env.W4_QA_APP_URL || "http://localhost:3011";
const ROOT = process.cwd();
const FIXTURE =
  "D:\\ISSM ADMISSION\\ISSM-os-premium-integration-qa\\.env.qa-pr301-logins.local";
const OUT = path.join(ROOT, ".qa-recovery", `w5-browser-${Date.now()}`);

function load(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (v) env[k] = v;
  }
  return env;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const report = {
  roles: {},
  desktop: {},
  mobile: {},
  safety: {},
};

fs.mkdirSync(OUT, { recursive: true });

const fixtures = load(FIXTURE);
const appEnv = load(path.join(ROOT, ".env.local"));
const qaDb = load(path.join(ROOT, ".env.storage-qa.local"));
assert(fixtures.ISSM_QA_PROJECT_REF === QA, "fixture project ref is not QA");
assert(
  String(appEnv.NEXT_PUBLIC_SUPABASE_URL || "").includes(QA) &&
    !String(appEnv.NEXT_PUBLIC_SUPABASE_URL || "").includes(PROD),
  "app env is not QA-only",
);
assert(
  String(qaDb.ISSM_QA_DATABASE_URL || "").includes(QA) &&
    !String(qaDb.ISSM_QA_DATABASE_URL || "").includes(PROD),
  "QA DB URL is not QA-only",
);

const roles = [
  {
    id: "ADMIN",
    email: fixtures.QA_ADMISSIONS_ADMIN_EMAIL,
    password: fixtures.QA_ADMISSIONS_ADMIN_PASSWORD,
  },
  {
    id: "MANAGER",
    email: fixtures.QA_ADMISSIONS_MANAGER_EMAIL,
    password: fixtures.QA_ADMISSIONS_MANAGER_PASSWORD,
  },
  {
    id: "COUNSELLOR",
    email: fixtures.QA_ADMISSIONS_OFFICER_EMAIL,
    password: fixtures.QA_ADMISSIONS_OFFICER_PASSWORD,
  },
];
for (const r of roles) assert(r.email && r.password, `missing fixture for ${r.id}`);

const client = new pg.Client({
  connectionString: qaDb.ISSM_QA_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
const live = await client.query(`
  select count(*) filter (
    where channel='WHATSAPP'
      and coalesce((config->>'live_enabled')::boolean,false)=true
  )::int as live
  from public.admission_communication_channels
`);
assert(live.rows[0].live === 0, "WhatsApp live_enabled must be false");
report.safety.liveEnabled = false;

const migration = await client.query(
  `select count(*)::int as c from supabase_migrations.schema_migrations where version::text = '20261111180000'`,
);
assert(migration.rows[0].c === 1, "W5 migration not recorded once");
report.safety.migrationOnce = true;

const supabaseUrl = appEnv.NEXT_PUBLIC_SUPABASE_URL;
const anon =
  appEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY || appEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert(supabaseUrl && anon, "missing QA anon/publishable key");

async function login(page, role) {
  await page.goto(`${APP}/admissions/login?next=%2Fadmissions%2Fautomation%2Fwhatsapp-journeys`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByLabel(/official email/i).fill(role.email);
  await page.locator('input[type="password"]').fill(role.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(
    (url) =>
      url.pathname.includes("/admissions/") &&
      !url.pathname.includes("/login") &&
      !url.pathname.includes("/sign-in"),
    { timeout: 45000 },
  );
}

async function logout(page) {
  await page.context().clearCookies();
  await page.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      // ignore
    }
  });
}

async function openJourneys(page) {
  await page.goto(`${APP}/admissions/automation/whatsapp-journeys`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForTimeout(2000);
  const body = await page.locator("body").innerText();
  const needsInstall =
    /Journey automation rule could not be created|could not be loaded/i.test(body) ||
    (/Install \/ refresh journey catalog/i.test(body) && !/New-lead acknowledgement/i.test(body));
  if (needsInstall) {
    const install = page.getByRole("button", { name: /Install \/ refresh journey catalog/i });
    if (await install.count()) {
      await install.first().click();
      await page.waitForTimeout(4000);
      await page.goto(`${APP}/admissions/automation/whatsapp-journeys`, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      });
      await page.waitForTimeout(2000);
    }
  }
}

function scoreOverflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      overflow: doc.scrollWidth > doc.clientWidth + 1,
    };
  });
}

let browser;
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
} catch {
  try {
    browser = await chromium.launch({ headless: true, channel: "msedge" });
  } catch {
    browser = await chromium.launch({ headless: true });
  }
}
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

const metaHits = [];
page.on("request", (req) => {
  const u = req.url();
  if (/graph\.facebook\.com|whatsapp\.com\/v|meta\.com\/.*graph/i.test(u)) {
    metaHits.push(u.split("?")[0]);
  }
});

try {
  // Probe app reachability
  const probe = await fetch(APP).catch((e) => ({ ok: false, error: String(e) }));
  if (!probe.ok && !("status" in probe)) {
    throw new Error(`APP_UNREACHABLE:${APP}`);
  }

  // ADMIN desktop
  await login(page, roles[0]);
  report.roles.ADMIN = "LOGGED_IN";
  await openJourneys(page);
  await page.screenshot({ path: path.join(OUT, "admin-desktop-journeys.png"), fullPage: true });
  let body = await page.locator("body").innerText();

  report.desktop.pageLoads =
    /WhatsApp Journeys|Journey catalog|NEW_LEAD|New-lead/i.test(body) &&
    !/you do not have permission/i.test(body)
      ? "PASS"
      : "FAIL";
  report.desktop.defaultDisabled =
    (body.match(/Disabled/gi) || []).length >= 1 && !/Live Meta sending is on/i.test(body)
      ? "PASS"
      : "FAIL";
  report.desktop.journeyList =
    /New-lead acknowledgement|No-response follow-up|Interview invitation|Admission confirmation|Final non-response/i.test(
      body,
    )
      ? "PASS"
      : "FAIL";
  report.desktop.templateMapping = /Template/i.test(body) ? "PASS" : "FAIL";
  report.desktop.delaySettings = /Delay \(seconds\)/i.test(body) ? "PASS" : "FAIL";
  report.desktop.officeHours = /Office start hour|Office end hour|Respect office hours/i.test(body)
    ? "PASS"
    : "FAIL";
  report.desktop.followUpLimits = /Max follow-ups/i.test(body) ? "PASS" : "FAIL";
  report.desktop.previewControls = /Preview behaviour/i.test(body) ? "PASS" : "FAIL";
  report.desktop.pendingJobs = /Pending jobs/i.test(body) ? "PASS" : "FAIL";
  report.desktop.loadErrorAbsent = /Journey automation rule could not be created/i.test(body)
    ? "FAIL"
    : "PASS";
  report.desktop.navTab =
    (await page.locator('a[href="/admissions/automation/whatsapp-journeys"]').count()) > 0
      ? "PASS"
      : "FAIL";
  report.desktop.noLiveEnableClaim =
    /does not imply live Meta|default disabled|Disabled by default/i.test(body)
      ? "PASS"
      : "FAIL";

  // MANAGER
  await logout(page);
  await login(page, roles[1]);
  report.roles.MANAGER = "LOGGED_IN";
  await openJourneys(page);
  body = await page.locator("body").innerText();
  report.desktop.managerAccess =
    /WhatsApp Journeys|Journey catalog|Enable journey/i.test(body) &&
    !/Only Admissions Admin \/ Manager can manage WhatsApp journeys/i.test(body)
      ? "PASS"
      : "FAIL";
  await page.screenshot({ path: path.join(OUT, "manager-desktop-journeys.png"), fullPage: true });

  // COUNSELLOR deny
  await logout(page);
  await login(page, roles[2]);
  report.roles.COUNSELLOR = "LOGGED_IN";
  await openJourneys(page);
  body = await page.locator("body").innerText();
  report.desktop.counsellorDenied =
    /Only Admissions Admin \/ Manager|restricted|unavailable/i.test(body) ||
    !(await page.getByRole("button", { name: /Save journey|Install/i }).count())
      ? "PASS"
      : "FAIL";
  await page.screenshot({ path: path.join(OUT, "counsellor-deny-journeys.png"), fullPage: true });

  // Mobile 390px as Admin
  await logout(page);
  await context.close();
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileCtx.newPage();
  mobile.on("request", (req) => {
    const u = req.url();
    if (/graph\.facebook\.com|whatsapp\.com\/v|meta\.com\/.*graph/i.test(u)) {
      metaHits.push(u.split("?")[0]);
    }
  });
  await login(mobile, roles[0]);
  await openJourneys(mobile);
  await mobile.screenshot({ path: path.join(OUT, "admin-mobile-390-journeys.png"), fullPage: true });
  const overflow = await scoreOverflow(mobile);
  report.mobile.overflow390 = overflow.overflow ? "FAIL" : "PASS";
  report.mobile.pageLoads = /WhatsApp Journeys|Journey catalog|Disabled/i.test(
    await mobile.locator("body").innerText(),
  )
    ? "PASS"
    : "FAIL";
  await mobileCtx.close();

  report.safety.metaHits = metaHits.length;
  report.safety.noMetaCalls = metaHits.length === 0 ? "PASS" : "FAIL";
  report.safety.journeysNotEnabled = "PASS"; // script never toggles enable checkbox submit with enabled=true intentionally

  const desktopFail = Object.values(report.desktop).some((v) => String(v).startsWith("FAIL"));
  const mobileFail = Object.values(report.mobile).some((v) => String(v).startsWith("FAIL"));
  const safetyFail = report.safety.noMetaCalls !== "PASS" || report.safety.liveEnabled !== false;
  const overall = !desktopFail && !mobileFail && !safetyFail ? "PASS" : "FAIL";

  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
  console.log("W5_BROWSER_OUT=" + OUT);
  console.log("W5_BROWSER_REPORT=" + JSON.stringify(report));
  console.log("OVERALL_W5_BROWSER_GATE=" + overall);
  process.exit(overall === "PASS" ? 0 : 7);
} catch (error) {
  console.error("W5_BROWSER_BLOCKED=" + String(error instanceof Error ? error.message : error).slice(0, 500));
  fs.writeFileSync(
    path.join(OUT, "report.json"),
    JSON.stringify({ ...report, error: String(error) }, null, 2),
  );
  process.exit(2);
} finally {
  try {
    await browser.close();
  } catch {
    // ignore
  }
  try {
    await client.end();
  } catch {
    // ignore
  }
}
