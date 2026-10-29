/**
 * PR #301 QA-only live browser acceptance.
 * Loads ONLY .env.storage-qa.local + .env.qa-pr301-logins.local.
 * Refuses production. Seeds isolated soft-deleted leads; cleans them up.
 *
 *   node scripts/qa/pr301-qa-browser-acceptance.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const PORT = process.env.PR301_QA_PORT || "3017";
const BASE = `http://127.0.0.1:${PORT}`;
const STORAGE = path.join(ROOT, ".env.storage-qa.local");
const LOGINS = path.join(ROOT, ".env.qa-pr301-logins.local");
const EVIDENCE = path.join(ROOT, "scripts/qa/.tmp-pr301-browser-evidence");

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

function assertQa(env) {
  if (env.ISSM_QA_PROJECT_REF !== QA) throw new Error("QA ref mismatch");
  const url = env.NEXT_PUBLIC_SUPABASE_URL || "";
  const db = env.ISSM_R1_DEV_DATABASE_URL || env.ISSM_QA_DATABASE_URL || "";
  if (!url.includes(QA) || url.includes(PROD)) throw new Error("refused: non-QA supabase URL");
  if (!db.includes(QA) || db.includes(PROD)) throw new Error("refused: non-QA database URL");
}

const storage = loadEnv(STORAGE);
const logins = loadEnv(LOGINS);
assertQa({ ...storage, ...logins });
if (!logins.QA_GSA_EMAIL || !logins.QA_ADMISSIONS_OFFICER_EMAIL) {
  throw new Error("BLOCKED: missing .env.qa-pr301-logins.local — run identity provision first");
}

const anon =
  storage.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  storage.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";
const secret = storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";
const dbUrl = storage.ISSM_R1_DEV_DATABASE_URL || storage.ISSM_QA_DATABASE_URL;

fs.mkdirSync(EVIDENCE, { recursive: true });
const report = {
  qa_ref: QA,
  base: BASE,
  roles: {},
  deletion: {},
  university: {},
  cross_institution: {},
  logo: {},
  blockers: [],
};

function mark(section, key, value) {
  report[section][key] = value;
  console.log(`${section}.${key}=${typeof value === "string" ? value : JSON.stringify(value)}`);
}

async function waitForServer(url, ms = 180_000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("QA app did not become ready");
}

async function seedLeads(pgClient, actorUserId, institutionId) {
  const stamp = Date.now();
  const leadIds = [];
  for (let i = 0; i < 3; i++) {
    const leadNumber = `PR301-DL-${stamp}-${i}`;
    const inserted = await pgClient.query(
      `insert into public.admission_leads (
         institution_id, lead_number, first_name, last_name, mobile, source, status,
         deleted_at, deleted_by, created_at, updated_at
       ) values ($1,$2,'PR301','DeleteProbe',$3,'MANUAL','NEW', now(), $4, now(), now())
       returning id`,
      [institutionId, leadNumber, `9${String(stamp).slice(-8)}${i}`, actorUserId],
    );
    const leadId = inserted.rows[0].id;
    leadIds.push(leadId);
    await pgClient.query(
      `insert into public.admission_deleted_leads (
         institution_id, lead_id, lead_number, display_name, mobile, source,
         status_before, snapshot, deleted_by, deleted_by_name, deleted_at
       ) values ($1,$2,$3,$4,$5,'MANUAL','NEW',$6::jsonb,$7,'PR301 QA',$8)
       on conflict (lead_id) do nothing`,
      [
        institutionId,
        leadId,
        leadNumber,
        `PR301 DeleteProbe ${i}`,
        `9${String(stamp).slice(-8)}${i}`,
        JSON.stringify({ pr301: true, i }),
        actorUserId,
        new Date().toISOString(),
      ],
    );
  }
  return leadIds;
}

async function cleanupLeads(pgClient, leadIds) {
  if (!leadIds.length) return;
  await pgClient.query(
    `delete from public.data_protection_deletion_requests where target_lead_id = any($1::uuid[])`,
    [leadIds],
  );
  await pgClient.query(`delete from public.admission_deleted_leads where lead_id = any($1::uuid[])`, [
    leadIds,
  ]);
  await pgClient.query(`delete from public.admission_leads where id = any($1::uuid[])`, [leadIds]);
}

async function moduleLogin(page, { path: loginPath, email, password, role }) {
  await page.goto(`${BASE}${loginPath}`);
  const emailField = page.getByLabel("Official email");
  if (!(await emailField.isVisible().catch(() => false))) {
    const signOut = page.getByRole("button", { name: "Sign out" });
    if (await signOut.isVisible().catch(() => false)) {
      await signOut.click();
      await page.waitForTimeout(800);
    }
    await page.goto(`${BASE}${loginPath}`);
  }
  await page.getByLabel("Official email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Sign in as").selectOption(role);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function gsaLogin(page, email, password, nextPath) {
  const next = encodeURIComponent(nextPath);
  await page.goto(`${BASE}/super-admin/login?next=${next}`);
  await page.getByLabel("Official email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !u.pathname.includes("/super-admin/login"), { timeout: 60_000 });
}

async function clearSession(page) {
  await page.context().clearCookies();
  await page.goto(`${BASE}/`);
}

async function ensureSidebarVisible(page) {
  const logo = page.getByRole("img", { name: "ISSM College OS" }).first();
  if (await logo.isVisible().catch(() => false)) return;
  const openers = [
    page.getByRole("button", { name: /Open navigation|Open menu|Menu/i }).first(),
    page.locator("button.issm-nav-open, button.issm-mobile-nav-toggle, .issm-topbar button").first(),
  ];
  for (const opener of openers) {
    if (await opener.isVisible().catch(() => false)) {
      await opener.click().catch(() => undefined);
      await page.waitForTimeout(400);
      if (await logo.isVisible().catch(() => false)) return;
    }
  }
}

async function logoChecks(page, label) {
  await ensureSidebarVisible(page);
  let brand = page.getByRole("img", { name: "ISSM College OS" }).first();
  if (!(await brand.isVisible().catch(() => false))) {
    brand = page.locator(".issm-brand-logo-frame img, .issm-sidebar img, img[alt*='ISSM']").first();
  }
  await brand.waitFor({ state: "visible", timeout: 45_000 });
  const box = await brand.boundingBox();
  const natural = await brand.evaluate((el) => ({
    w: el.naturalWidth || 0,
    h: el.naturalHeight || 0,
    complete: Boolean(el.complete),
    cw: el.clientWidth || 0,
    ch: el.clientHeight || 0,
  }));
  const shot = path.join(EVIDENCE, `logo-${label}.png`);
  await page.screenshot({ path: shot, fullPage: false });
  const ratioBox = box && box.height > 0 ? box.width / box.height : 0;
  const ratioNat = natural.h > 0 ? natural.w / natural.h : ratioBox;
  const ok =
    Boolean(box) &&
    box.width >= 20 &&
    box.height >= 16 &&
    (natural.w === 0 || Math.abs(ratioBox - ratioNat) < 0.5);
  mark("logo", label, {
    ok,
    url: page.url(),
    box,
    natural,
    shot: path.basename(shot),
  });
  return ok;
}

const pgClient = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await pgClient.connect();

const inst = await pgClient.query(
  `select id from public.institutions order by created_at nulls last limit 1`,
);
const institutionId = inst.rows[0]?.id;
const officerUser = await pgClient.query(
  `select id from public.users where lower(email)=lower($1) limit 1`,
  [logins.QA_ADMISSIONS_OFFICER_EMAIL],
);
const actorUserId = officerUser.rows[0]?.id;
if (!institutionId || !actorUserId) {
  await pgClient.end();
  throw new Error("BLOCKED: institution or officer user missing in QA");
}

let leadIds = [];
let server = null;
let browser = null;

try {
  leadIds = await seedLeads(pgClient, actorUserId, institutionId);
  mark("deletion", "seeded_leads", leadIds.length);

  // Ensure isolated QA awarding universities exist for confirmation/correction tests.
  const offeringRow = await pgClient.query(
    `select id from public.admission_program_offerings where institution_id = $1 limit 1`,
    [institutionId],
  );
  const offeringId = offeringRow.rows[0]?.id;
  await pgClient.query(
    `insert into public.admission_awarding_universities
       (institution_id, code, name, country, status, created_by, updated_by)
     select $1,'PR301-U1','PR301 University Alpha','IN','ACTIVE',$2,$2
     where not exists (
       select 1 from public.admission_awarding_universities
       where institution_id = $1 and lower(code) = lower('PR301-U1')
     )`,
    [institutionId, actorUserId],
  );
  await pgClient.query(
    `insert into public.admission_awarding_universities
       (institution_id, code, name, country, status, created_by, updated_by)
     select $1,'PR301-U2','PR301 University Beta','IN','ACTIVE',$2,$2
     where not exists (
       select 1 from public.admission_awarding_universities
       where institution_id = $1 and lower(code) = lower('PR301-U2')
     )`,
    [institutionId, actorUserId],
  );
  const univs = await pgClient.query(
    `select id, code, name from public.admission_awarding_universities
     where institution_id = $1 and status = 'ACTIVE'
       and code in ('PR301-U1','PR301-U2')
     order by code`,
    [institutionId],
  );
  if (offeringId) {
    for (const uni of univs.rows) {
      await pgClient.query(
        `insert into public.admission_program_offering_universities
           (institution_id, admission_program_offering_id, awarding_university_id, status, created_by, updated_by)
         select $1,$2,$3,'ACTIVE',$4,$4
         where not exists (
           select 1 from public.admission_program_offering_universities
           where admission_program_offering_id = $2 and awarding_university_id = $3
         )`,
        [institutionId, offeringId, uni.id, actorUserId],
      );
    }
  }
  mark("university", "available_count", univs.rows.length);

  // Align confirmed row + application offering mapping for university correction.
  if (univs.rows[0] && offeringId) {
    await pgClient.query(
      `update public.admission_confirmations c
       set admission_program_offering_id = coalesce(c.admission_program_offering_id, $1),
           awarding_university_id = coalesce(c.awarding_university_id, $2),
           snapshot_awarding_university_code = coalesce(c.snapshot_awarding_university_code, $3),
           snapshot_awarding_university_name = coalesce(c.snapshot_awarding_university_name, $4),
           updated_at = now()
       where c.id = (
         select id from public.admission_confirmations
         where status = 'CONFIRMED'
         order by confirmed_at desc nulls last
         limit 1
       )`,
      [offeringId, univs.rows[0].id, univs.rows[0].code, univs.rows[0].name],
    );
    await pgClient.query(
      `update public.admission_applications a
       set awarding_university_id = coalesce(a.awarding_university_id, $1),
           admission_program_offering_id = coalesce(a.admission_program_offering_id, $2),
           updated_at = now()
       where a.id = (
         select application_id from public.admission_confirmations
         where status = 'CONFIRMED'
         order by confirmed_at desc nulls last
         limit 1
       )`,
      [univs.rows[0].id, offeringId],
    );
  }
  const confirmation = await pgClient.query(
    `select c.id, c.awarding_university_id, c.application_id, c.snapshot_awarding_university_code,
            c.admission_program_offering_id
     from public.admission_confirmations c
     where c.status = 'CONFIRMED'
     order by c.confirmed_at desc nulls last
     limit 1`,
  );
  mark("university", "has_confirmed_row", Boolean(confirmation.rows[0]));

  const instCount = await pgClient.query(`select count(*)::int as n from public.institutions`);
  mark("cross_institution", "institution_count", instCount.rows[0].n);

  // Cross-campus visibility proof (same institution) — transactional rollback.
  await pgClient.query("begin");
  try {
    const ctx = await pgClient.query(
      `select
         (select id from public.users u
           where exists (
             select 1 from public.admissions_staff_memberships m
             where m.user_id = u.id and m.status = 'ACTIVE'
           ) limit 1) as staff_id,
         (select id from public.campuses where code = 'ALU' limit 1) as alu_id,
         (select id from public.campuses where code = 'MUST' limit 1) as must_id,
         (select id from public.admission_program_offerings limit 1) as offering_id`,
    );
    const row = ctx.rows[0];
    if (row.staff_id && row.alu_id && row.must_id && row.offering_id) {
      const mkApp = async (campusId, suffix) => {
        const applicant = await pgClient.query(
          `insert into public.admission_applicants (
             institution_id, first_name, last_name, email, mobile, status, created_by, updated_by
           ) values ($1,'PR301','Vis',$2,$3,'ACTIVE',$4,$4) returning id`,
          [
            institutionId,
            `pr301-vis-${suffix}-${Date.now()}@example.test`,
            `8${String(Date.now()).slice(-9)}`,
            row.staff_id,
          ],
        );
        const app = await pgClient.query(
          `insert into public.admission_applications (
             institution_id, applicant_id, admission_program_offering_id, application_number,
             status, campus_id, created_by, updated_by
           ) values ($1,$2,$3,$4,'DRAFT',$5,$6,$6) returning id`,
          [
            institutionId,
            applicant.rows[0].id,
            row.offering_id,
            `PR301-VIS-${suffix}-${Date.now()}`,
            campusId,
            row.staff_id,
          ],
        );
        return app.rows[0].id;
      };
      const aluApp = await mkApp(row.alu_id, "alu");
      const mustApp = await mkApp(row.must_id, "must");
      await pgClient.query("select set_config('request.jwt.claim.sub', $1, true)", [row.staff_id]);
      await pgClient.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
      await pgClient.query("set local role authenticated");
      const visible = await pgClient.query(
        `select id from public.admission_applications where id = any($1::uuid[])`,
        [[aluApp, mustApp]],
      );
      const ids = new Set(visible.rows.map((r) => r.id));
      mark("cross_institution", "cross_campus_visible", {
        alu: ids.has(aluApp),
        must: ids.has(mustApp),
        pass: ids.has(aluApp) && ids.has(mustApp),
      });
    } else {
      mark("cross_institution", "cross_campus_visible", "SKIPPED_FIXTURES");
    }
  } finally {
    await pgClient.query("rollback");
  }

  // Cross-institution denial: forged institution id must yield zero rows under RLS.
  await pgClient.query("begin");
  try {
    await pgClient.query("select set_config('request.jwt.claim.sub', $1, true)", [actorUserId]);
    await pgClient.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
    await pgClient.query("set local role authenticated");
    const forged = await pgClient.query(
      `select count(*)::int as n from public.admission_applications
       where institution_id = '00000000-0000-4000-8000-000000000099'`,
    );
    mark("cross_institution", "forged_institution_denied", forged.rows[0].n === 0);
  } finally {
    await pgClient.query("rollback");
  }

  server = spawn(
    process.execPath,
    ["--use-system-ca", "./node_modules/next/dist/bin/next", "dev", "-p", PORT, "-H", "127.0.0.1"],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: storage.NEXT_PUBLIC_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anon,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
        NEXT_PUBLIC_APP_URL: BASE,
        SUPABASE_SECRET_KEY: secret,
        SUPABASE_SERVICE_ROLE_KEY: secret,
        PORT,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --use-system-ca`.trim(),
      },
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    },
  );
  server.stdout.on("data", () => undefined);
  server.stderr.on("data", () => undefined);
  console.log("QA_APP_STARTING port=" + PORT + " ref=" + QA);
  await waitForServer(BASE);
  mark("roles", "qa_app_ready", true);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // --- Role browser logins ---
  const roleCases = [
    {
      key: "gsa",
      run: async () => {
        await gsaLogin(
          page,
          logins.QA_GSA_EMAIL,
          logins.QA_GSA_PASSWORD,
          "/super-admin/data-protection/requests",
        );
        const ok = page.url().includes("/super-admin/data-protection/requests");
        await page.screenshot({ path: path.join(EVIDENCE, "role-gsa.png") });
        return ok;
      },
    },
    {
      key: "admissions_admin",
      run: async () => {
        await clearSession(page);
        await moduleLogin(page, {
          path: "/admissions/login",
          email: logins.QA_ADMISSIONS_ADMIN_EMAIL,
          password: logins.QA_ADMISSIONS_ADMIN_PASSWORD,
          role: "MODULE_ADMIN",
        });
        await page.waitForURL(/\/admissions\/(admin|dashboard)/, { timeout: 60_000 });
        await page.goto(`${BASE}/admissions/applications`);
        await page.waitForTimeout(2000);
        const viewingCampus = await page.getByText(/Viewing campus/i).count();
        const body = await page.locator("body").innerText();
        const ok =
          /application|applications|Reached funnel|Active in journey|No applications/i.test(body) &&
          viewingCampus === 0;
        await page.screenshot({ path: path.join(EVIDENCE, "role-admissions-admin.png") });
        mark("roles", "admissions_admin_no_campus_viewing_chip", viewingCampus === 0);
        return ok;
      },
    },
    {
      key: "admissions_manager",
      run: async () => {
        await clearSession(page);
        await moduleLogin(page, {
          path: "/admissions/login",
          email: logins.QA_ADMISSIONS_MANAGER_EMAIL,
          password: logins.QA_ADMISSIONS_MANAGER_PASSWORD,
          role: "ADMISSIONS_MANAGER",
        });
        await page.waitForURL(/\/admissions\/(dashboard|admin)/, { timeout: 60_000 });
        await page.goto(`${BASE}/admissions/applications`);
        await page.waitForTimeout(2000);
        const viewingCampus = await page.getByText(/Viewing campus/i).count();
        await page.screenshot({ path: path.join(EVIDENCE, "role-admissions-manager.png") });
        mark("roles", "manager_no_campus_viewing_chip", viewingCampus === 0);
        return viewingCampus === 0 && /\/admissions\//.test(page.url());
      },
    },
    {
      key: "admissions_officer",
      run: async () => {
        await clearSession(page);
        await moduleLogin(page, {
          path: "/admissions/login",
          email: logins.QA_ADMISSIONS_OFFICER_EMAIL,
          password: logins.QA_ADMISSIONS_OFFICER_PASSWORD,
          role: "ADMISSIONS_ADMIN",
        });
        await page.waitForURL(/\/admissions\/(dashboard|admin)/, { timeout: 60_000 });
        return /\/admissions\//.test(page.url());
      },
    },
    {
      key: "academics_head",
      run: async () => {
        await clearSession(page);
        await moduleLogin(page, {
          path: "/academics/login",
          email: logins.QA_ACADEMICS_ADMIN_EMAIL,
          password: logins.QA_ACADEMICS_ADMIN_PASSWORD,
          role: "MODULE_ADMIN",
        });
        await page.waitForURL(/\/academics\/admin/, { timeout: 60_000 });
        return /\/academics\/admin/.test(page.url());
      },
    },
  ];

  for (const role of roleCases) {
    try {
      const ok = await role.run();
      mark("roles", role.key, ok ? "PASS" : "FAIL");
      if (!ok) report.blockers.push(`role login failed: ${role.key}`);
    } catch (error) {
      mark("roles", role.key, "ERROR:" + String(error.message || error).slice(0, 200));
      report.blockers.push(`role ${role.key}: ${String(error.message || error).slice(0, 160)}`);
    }
  }

  // --- Logo: desktop / mobile / collapsed (authenticated shell) ---
  try {
    await clearSession(page);
    await moduleLogin(page, {
      path: "/admissions/login",
      email: logins.QA_ADMISSIONS_ADMIN_EMAIL,
      password: logins.QA_ADMISSIONS_ADMIN_PASSWORD,
      role: "MODULE_ADMIN",
    });
    await page.waitForURL(/\/admissions\/(admin|dashboard)/, { timeout: 60_000 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/admissions/dashboard`);
    await page.waitForURL(/\/admissions\/dashboard/, { timeout: 60_000 });
    await page.waitForSelector(".issm-shell-admissions .issm-sidebar", { timeout: 30_000 });
    const desktopOk = await logoChecks(page, "desktop");
    if (!page.url().includes("/admissions/dashboard")) {
      throw new Error("logo desktop not on authenticated dashboard: " + page.url());
    }

    const collapseBtn = page
      .locator(
        'button.issm-sidebar-collapse, [aria-label*="Collapse" i], [aria-label*="Expand" i]',
      )
      .first();
    if (await collapseBtn.isVisible().catch(() => false)) {
      await collapseBtn.click();
      await page.waitForTimeout(600);
    } else {
      await page.evaluate(() => {
        const shell = document.querySelector(".issm-shell-admissions");
        if (shell) shell.setAttribute("data-sidebar-collapsed", "true");
      });
      await page.waitForTimeout(400);
    }
    const collapsedOk = await logoChecks(page, "collapsed");
    mark("logo", "collapsed_on_shell", page.url().includes("/admissions/dashboard"));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/admissions/dashboard`);
    await page.waitForURL(/\/admissions\/dashboard/, { timeout: 60_000 });
    await page.waitForTimeout(800);
    const menu = page
      .getByRole("button", { name: /Open navigation|Menu|Open menu/i })
      .first();
    if (await menu.isVisible().catch(() => false)) {
      await menu.click().catch(() => undefined);
      await page.waitForTimeout(500);
    }
    const mobileOk = await logoChecks(page, "mobile");
    const shellAuthenticated =
      !page.url().includes("/login") && page.url().includes("/admissions/");
    mark("logo", "summary", {
      desktop: desktopOk && shellAuthenticated,
      collapsed: collapsedOk && shellAuthenticated,
      mobile: mobileOk,
      shellAuthenticated,
      pass: desktopOk && collapsedOk && mobileOk && shellAuthenticated,
    });
    if (!(desktopOk && collapsedOk && mobileOk && shellAuthenticated)) {
      report.blockers.push("logo visual checks failed or not on authenticated shell");
    }
  } catch (error) {
    mark("logo", "summary", "ERROR:" + String(error.message || error).slice(0, 200));
    report.blockers.push("logo: " + String(error.message || error).slice(0, 160));
  }

  // --- Deletion create / cancel / approve / reject via authenticated RPCs + UI smoke ---
  try {
    await clearSession(page);
    await moduleLogin(page, {
      path: "/admissions/login",
      email: logins.QA_ADMISSIONS_OFFICER_EMAIL,
      password: logins.QA_ADMISSIONS_OFFICER_PASSWORD,
      role: "ADMISSIONS_ADMIN",
    });
    await page.waitForURL(/\/admissions\//, { timeout: 60_000 });
    await page.goto(`${BASE}/admissions/deletion-requests`);
    await page.waitForTimeout(2500);
    const unavailable = await page.getByText(/Deletion request workflow is not available/i).count();
    const leadsVisible = await page.getByText(/PR301 DeleteProbe|Soft-deleted leads|Archived leads/i).count();
    mark("deletion", "ui_workflow_available", unavailable === 0);
    mark("deletion", "ui_seeded_leads_visible", leadsVisible > 0);
    await page.screenshot({ path: path.join(EVIDENCE, "deletion-staff-workspace.png") });

    // Authenticated RPC path with officer JWT (same QA project).
    const officerClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: officerLoginErr } = await officerClient.auth.signInWithPassword({
      email: logins.QA_ADMISSIONS_OFFICER_EMAIL,
      password: logins.QA_ADMISSIONS_OFFICER_PASSWORD,
    });
    if (officerLoginErr) throw officerLoginErr;

    const createOne = async (leadId, reason) => {
      const { data, error } = await officerClient.rpc("create_data_protection_deletion_request", {
        p_lead_id: leadId,
        p_reason: reason,
        p_client_request_id: `pr301-${leadId.slice(0, 8)}-${Date.now()}`,
      });
      if (error) throw error;
      return data;
    };

    const cancelRes = await createOne(leadIds[0], "PR301 cancel path acceptance reason");
    mark("deletion", "create_for_cancel", cancelRes);
    const cancelId = cancelRes?.id;
    const { data: cancelled, error: cancelErr } = await officerClient.rpc(
      "cancel_data_protection_deletion_request",
      {
        p_request_id: cancelId,
        p_client_request_id: `pr301-cancel-${Date.now()}`,
      },
    );
    if (cancelErr) throw cancelErr;
    mark("deletion", "cancel", cancelled);

    const approveSeed = await createOne(leadIds[1], "PR301 approve path acceptance reason");
    mark("deletion", "create_for_approve", approveSeed);
    const rejectSeed = await createOne(leadIds[2], "PR301 reject path acceptance reason");
    mark("deletion", "create_for_reject", rejectSeed);
    await officerClient.auth.signOut();

    const gsaClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: gsaLoginErr } = await gsaClient.auth.signInWithPassword({
      email: logins.QA_GSA_EMAIL,
      password: logins.QA_GSA_PASSWORD,
    });
    if (gsaLoginErr) throw gsaLoginErr;

    const { data: approved, error: approveErr } = await gsaClient.rpc(
      "approve_data_protection_deletion_request",
      {
        p_request_id: approveSeed.id,
        p_decision_reason: "PR301 QA approve decision reason",
        p_confirm_reference: String(approveSeed.requestReference || approveSeed.id),
        p_client_request_id: `pr301-approve-${Date.now()}`,
      },
    );
    if (approveErr) throw approveErr;
    mark("deletion", "approve", approved);

    const { data: rejected, error: rejectErr } = await gsaClient.rpc(
      "reject_data_protection_deletion_request",
      {
        p_request_id: rejectSeed.id,
        p_decision_reason: "PR301 QA reject decision reason",
        p_client_request_id: `pr301-reject-${Date.now()}`,
      },
    );
    if (rejectErr) throw rejectErr;
    mark("deletion", "reject", rejected);
    await gsaClient.auth.signOut();

    // GSA UI open
    await clearSession(page);
    await gsaLogin(
      page,
      logins.QA_GSA_EMAIL,
      logins.QA_GSA_PASSWORD,
      "/super-admin/data-protection/requests",
    );
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(EVIDENCE, "deletion-gsa-workspace.png") });
    mark("deletion", "gsa_ui_open", page.url().includes("/data-protection/requests"));

    const createOk = ["OK", "CREATED", "DUPLICATE_PENDING"].includes(
      String(cancelRes?.code || "").toUpperCase(),
    ) || Boolean(cancelRes?.id);
    const cancelOk = String(cancelled?.code || cancelled?.status || "").toUpperCase().includes("CANCEL") ||
      cancelled?.status === "CANCELLED" ||
      String(cancelled?.code || "") === "OK";
    const approveOk = Boolean(approved) && String(approved?.code || "OK") !== "NOT_AUTHORIZED";
    const rejectOk = Boolean(rejected) && String(rejected?.code || "OK") !== "NOT_AUTHORIZED";
    mark("deletion", "summary", {
      create: createOk,
      cancel: cancelOk,
      approve: approveOk,
      reject: rejectOk,
      ui_available: unavailable === 0,
      pass: createOk && cancelOk && approveOk && rejectOk && unavailable === 0,
    });
    if (!(createOk && cancelOk && approveOk && rejectOk && unavailable === 0)) {
      report.blockers.push("deletion workflow acceptance incomplete");
    }
  } catch (error) {
    mark("deletion", "summary", "ERROR:" + String(error.message || error).slice(0, 300));
    report.blockers.push("deletion: " + String(error.message || error).slice(0, 200));
  }

  // --- University selection + Academics Head correction ---
  try {
    if (univs.rows.length < 2) {
      mark("university", "summary", "BLOCKED: need >=2 awarding universities in QA");
      report.blockers.push("university: fewer than 2 admission_awarding_universities in QA");
    } else if (!confirmation.rows[0]) {
      mark("university", "summary", "BLOCKED: no CONFIRMED admission_confirmations in QA");
      report.blockers.push("university: no confirmed student for Academics correction");
    } else {
      const conf = confirmation.rows[0];
      const alt =
        univs.rows.find((u) => u.id !== conf.awarding_university_id) || univs.rows[0];
      const primary = univs.rows.find((u) => u.id === conf.awarding_university_id) || univs.rows[0];

      // Explicit university selection via RPC (mirrors confirmation UI action).
      const apps = await pgClient.query(
        `select id, awarding_university_id, status, admission_program_offering_id
         from public.admission_applications
         where institution_id = $1
         order by updated_at desc nulls last
         limit 5`,
        [institutionId],
      );
      mark("university", "sample_apps", apps.rows.length);

      const adminClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await adminClient.auth.signInWithPassword({
        email: logins.QA_ADMISSIONS_ADMIN_EMAIL,
        password: logins.QA_ADMISSIONS_ADMIN_PASSWORD,
      });

      let setUnivResult = null;
      const confirmedAppId = conf.application_id;
      let targetApp =
        apps.rows.find((a) => a.id !== confirmedAppId && a.status !== "CONFIRMED") || null;
      if (!targetApp && offeringId) {
        const created = await pgClient.query(
          `with applicant as (
             insert into public.admission_applicants (
               institution_id, first_name, last_name, email, mobile, status, created_by, updated_by
             ) values ($1,'PR301','UnivSelect',$2,$3,'ACTIVE',$4,$4)
             returning id
           )
           insert into public.admission_applications (
             institution_id, applicant_id, admission_program_offering_id, application_number,
             status, campus_id, created_by, updated_by
           )
           select $1, applicant.id, $5, $6, 'SUBMITTED', $7, $4, $4
           from applicant
           returning id, awarding_university_id, status, admission_program_offering_id`,
          [
            institutionId,
            `pr301-univ-${Date.now()}@example.test`,
            `7${String(Date.now()).slice(-9)}`,
            actorUserId,
            offeringId,
            `PR301-UNIV-${Date.now()}`,
            (
              await pgClient.query(
                `select id from public.campuses where institution_id = $1 order by code limit 1`,
                [institutionId],
              )
            ).rows[0].id,
          ],
        );
        targetApp = created.rows[0];
        mark("university", "seeded_selection_app", targetApp.id);
      }
      if (targetApp) {
        // Ensure offering allows primary university.
        await pgClient.query(
          `insert into public.admission_program_offering_universities
             (institution_id, admission_program_offering_id, awarding_university_id, status, created_by, updated_by)
           select $1,$2,$3,'ACTIVE',$4,$4
           where not exists (
             select 1 from public.admission_program_offering_universities
             where admission_program_offering_id = $2 and awarding_university_id = $3
           )`,
          [institutionId, targetApp.admission_program_offering_id || offeringId, primary.id, actorUserId],
        );
        const { data, error } = await adminClient.rpc(
          "set_admission_application_awarding_university",
          {
            p_application_id: targetApp.id,
            p_awarding_university_id: primary.id,
            p_reason: "PR301 explicit university selection at confirmation",
          },
        );
        setUnivResult = error ? { error: error.message } : data;
      }
      mark("university", "explicit_selection_rpc", setUnivResult);
      await adminClient.auth.signOut();

      // Browser: confirmation panel university select presence on an application.
      await clearSession(page);
      await moduleLogin(page, {
        path: "/admissions/login",
        email: logins.QA_ADMISSIONS_ADMIN_EMAIL,
        password: logins.QA_ADMISSIONS_ADMIN_PASSWORD,
        role: "MODULE_ADMIN",
      });
      await page.waitForURL(/\/admissions\/(admin|dashboard)/, { timeout: 60_000 });
      if (targetApp) {
        await page.goto(`${BASE}/admissions/applications/${targetApp.id}`);
        await page.waitForTimeout(2500);
        const univSelect = page.locator(
          "#awardingUniversityId, select[name='awardingUniversityId']",
        );
        const univCount = await univSelect.count();
        mark("university", "confirm_ui_university_control", univCount > 0);
        await page.screenshot({ path: path.join(EVIDENCE, "university-application.png") });
      }

      // Academics Head correction + audit
      const academicsClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await academicsClient.auth.signInWithPassword({
        email: logins.QA_ACADEMICS_ADMIN_EMAIL,
        password: logins.QA_ACADEMICS_ADMIN_PASSWORD,
      });
      const beforeCode = conf.snapshot_awarding_university_code;
      const { data: corrected, error: corrErr } = await academicsClient.rpc(
        "update_confirmed_student_awarding_university",
        {
          p_confirmation_id: conf.id,
          p_university_id: alt.id,
          p_reason: "PR301 Academics Head correction acceptance test",
          p_client_request_id: `pr301-acad-corr-${Date.now()}`,
        },
      );
      mark("university", "academics_correction", corrErr ? { error: corrErr.message } : corrected);

      const audit = await pgClient.query(
        `select id, action, entity_type, reason, created_at
         from public.audit_logs
         where action = 'CONFIRMED_STUDENT_AWARDING_UNIVERSITY_UPDATED'
           and entity_id = $1
           and created_at > now() - interval '30 minutes'
         order by created_at desc
         limit 5`,
        [conf.id],
      );
      mark("university", "audit_rows", audit.rows.length);
      mark(
        "university",
        "audit_verified",
        audit.rows.some((r) => r.action === "CONFIRMED_STUDENT_AWARDING_UNIVERSITY_UPDATED"),
      );

      // Restore original university when possible
      if (!corrErr && conf.awarding_university_id) {
        await academicsClient.rpc("update_confirmed_student_awarding_university", {
          p_confirmation_id: conf.id,
          p_university_id: conf.awarding_university_id,
          p_reason: "PR301 restore original university after acceptance",
          p_client_request_id: `pr301-acad-restore-${Date.now()}`,
        });
      }
      await academicsClient.auth.signOut();

      // Browser Academics handover UI
      await clearSession(page);
      await moduleLogin(page, {
        path: "/academics/login",
        email: logins.QA_ACADEMICS_ADMIN_EMAIL,
        password: logins.QA_ACADEMICS_ADMIN_PASSWORD,
        role: "MODULE_ADMIN",
      });
      await page.waitForURL(/\/academics\/admin/, { timeout: 60_000 });
      await page.goto(`${BASE}/academics/admin/students/handover`);
      await page.waitForTimeout(2500);
      const bodyText = await page.locator("body").innerText();
      const correctLabel = await page.getByText(/Correct assigned university/i).count();
      mark(
        "university",
        "academics_handover_ui",
        correctLabel > 0 || /handover|admission|Awarding university/i.test(bodyText),
      );
      await page.screenshot({
        path: path.join(EVIDENCE, "university-academics-handover.png"),
      });

      const selectionOk = Boolean(
        setUnivResult && !setUnivResult.error && setUnivResult.awarding_university_id,
      );
      const correctionOk = Boolean(
        !corrErr && corrected && (corrected.awarding_university_id === alt.id || corrected.id),
      );
      const auditOk = audit.rows.length > 0;
      mark("university", "summary", {
        selectionOk,
        correctionOk,
        auditOk,
        beforeCode,
        altCode: alt.code,
        pass: Boolean(selectionOk && correctionOk && auditOk),
      });
      if (!(selectionOk && correctionOk && auditOk)) {
        report.blockers.push("university selection/correction/audit failed");
      }
    }
  } catch (error) {
    mark("university", "summary", "ERROR:" + String(error.message || error).slice(0, 300));
    report.blockers.push("university: " + String(error.message || error).slice(0, 200));
  }

  await browser.close();
  browser = null;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server) {
    server.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 1500));
    try {
      server.kill("SIGKILL");
    } catch {
      // ignore
    }
  }
  try {
    await cleanupLeads(pgClient, leadIds);
    mark("deletion", "cleanup", "DONE");
  } catch (error) {
    mark("deletion", "cleanup", "ERROR:" + String(error.message || error).slice(0, 160));
  }
  await pgClient.end();
}

const rolePass = ["gsa", "admissions_admin", "admissions_manager", "admissions_officer", "academics_head"].every(
  (k) => report.roles[k] === "PASS",
);
const deletionPass = report.deletion.summary?.pass === true;
const universityPass = report.university.summary?.pass === true;
const logoPass = report.logo.summary?.pass === true;
const crossPass =
  report.cross_institution.cross_campus_visible?.pass === true &&
  report.cross_institution.forged_institution_denied === true;

report.overall = {
  roles: rolePass,
  deletion: deletionPass,
  university: universityPass,
  logo: logoPass,
  cross_institution: crossPass,
  pass: rolePass && deletionPass && universityPass && logoPass && crossPass && report.blockers.length === 0,
};

fs.writeFileSync(
  path.join(EVIDENCE, "report.json"),
  JSON.stringify(report, null, 2),
);
console.log("PR301_BROWSER_ACCEPTANCE=" + (report.overall.pass ? "PASS" : "FAIL"));
console.log("BLOCKERS=" + JSON.stringify(report.blockers));
console.log("EVIDENCE_DIR=" + EVIDENCE);
process.exit(report.overall.pass ? 0 : 4);
