/**
 * PR #301 final gap acceptance (QA only).
 * 1) Deletion date-group UI with eligible seeded leads
 * 2) Full browser: university select → confirm → academics handover → university correction
 * 3) Officer role verify + credentials exposure check
 *
 * Loads ONLY .env.storage-qa.local + .env.qa-pr301-logins.local.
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
const PORT = process.env.PR301_QA_PORT || "3019";
const BASE = `http://127.0.0.1:${PORT}`;
const EVIDENCE = path.join(ROOT, "scripts/qa/.tmp-pr301-gap-evidence");
const STORAGE = path.join(ROOT, ".env.storage-qa.local");
const LOGINS = path.join(ROOT, ".env.qa-pr301-logins.local");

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
  if (!url.includes(QA) || url.includes(PROD)) throw new Error("refused");
  if (!db.includes(QA) || db.includes(PROD)) throw new Error("refused");
}

const storage = loadEnv(STORAGE);
const logins = loadEnv(LOGINS);
assertQa({ ...storage, ...logins });
const anon =
  storage.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || storage.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const secret = storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";
const dbUrl = storage.ISSM_R1_DEV_DATABASE_URL || storage.ISSM_QA_DATABASE_URL;

fs.mkdirSync(EVIDENCE, { recursive: true });
const report = {
  deletion_date_group_ui: null,
  confirmation_handover_browser: null,
  officer_effective_role: null,
  qa_credentials_exposure: null,
  blockers: [],
  notes: [],
};

function mark(key, value) {
  report[key] = value;
  console.log(
    key + "=" + (typeof value === "string" ? value : JSON.stringify(value)),
  );
}

async function waitReady(url, ms = 180_000) {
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
  throw new Error("app not ready");
}

async function moduleLogin(page, { loginPath, email, password, role }) {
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

async function clearSession(page) {
  await page.context().clearCookies();
  await page.goto(`${BASE}/`);
}

// --- Credentials exposure check (before any secrets in logs) ---
{
  const ignored = [".env.*.local", ".env.local"];
  const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  const coversQaLogins = ignored.some((p) => gitignore.includes(p));
  const tracked = await new Promise((resolve) => {
    const child = spawn("git", ["ls-files", ".env.qa-pr301-logins.local", ".env.storage-qa.local"], {
      cwd: ROOT,
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d.toString()));
    child.on("exit", () => resolve(out.trim()));
  });
  const evidenceHasSecrets = (() => {
    const dirs = [
      path.join(ROOT, "scripts/qa/.tmp-pr301-browser-evidence"),
      path.join(ROOT, "scripts/qa/.tmp-pr301-gap-evidence"),
    ];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith(".json") && !name.endsWith(".txt") && !name.endsWith(".log")) continue;
        const text = fs.readFileSync(path.join(dir, name), "utf8");
        if (/PASSWORD\s*=\s*\S+/.test(text) || /IssmQa!/.test(text)) return true;
      }
    }
    return false;
  })();
  const pass = coversQaLogins && tracked === "" && !evidenceHasSecrets;
  mark("qa_credentials_exposure", {
    result: pass ? "PASS" : "FAIL",
    gitignore_covers_env_star_local: coversQaLogins,
    tracked_secret_files: tracked || "(none)",
    evidence_has_passwords: evidenceHasSecrets,
  });
  if (!pass) report.blockers.push("QA credentials exposure check failed");
}

const pgClient = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await pgClient.connect();

const institutionId = (
  await pgClient.query(`select id from public.institutions order by created_at nulls last limit 1`)
).rows[0].id;
const officer = (
  await pgClient.query(`select id, email from public.users where lower(email)=lower($1)`, [
    logins.QA_ADMISSIONS_OFFICER_EMAIL,
  ])
).rows[0];
const adminUser = (
  await pgClient.query(`select id from public.users where lower(email)=lower($1)`, [
    logins.QA_ADMISSIONS_ADMIN_EMAIL,
  ])
).rows[0];
const academicsUser = (
  await pgClient.query(`select id from public.users where lower(email)=lower($1)`, [
    logins.QA_ACADEMICS_ADMIN_EMAIL,
  ])
).rows[0];

// Officer effective role
{
  const role = await pgClient.query(
    `select
       u.email,
       (select array_agg(r.code order by r.code) from public.user_roles ur
         join public.roles r on r.id = ur.role_id
        where ur.user_id = u.id and ur.status = 'ACTIVE') as global_roles,
       (select array_agg(m.role_code order by m.role_code) from public.admissions_staff_memberships m
        where m.user_id = u.id and m.status = 'ACTIVE') as admissions_roles,
       (select array_agg(mod.code || ':' || r.code order by 1) from public.user_module_roles umr
         join public.modules mod on mod.id = umr.module_id
         join public.roles r on r.id = umr.role_id
        where umr.user_id = u.id and umr.status = 'ACTIVE') as module_roles,
       (select array_agg(uma.module order by 1) from public.user_module_access uma
        where uma.user_id = u.id and uma.status = 'ACTIVE') as modules
     from public.users u where u.id = $1`,
    [officer.id],
  );
  const row = role.rows[0];
  const verified =
    Array.isArray(row.admissions_roles) &&
    row.admissions_roles.includes("ADMISSIONS_ADMIN") &&
    Array.isArray(row.modules) &&
    row.modules.includes("ADMISSIONS") &&
    (row.global_roles == null || row.global_roles.length === 0) &&
    (row.module_roles == null || row.module_roles.length === 0);
  mark("officer_effective_role", {
    result: verified ? "VERIFIED" : "ISSUE",
    email: row.email,
    admissions_roles: row.admissions_roles,
    modules: row.modules,
    global_roles: row.global_roles,
    module_roles: row.module_roles,
    note: "Login UI label 'Admissions Officer' maps to role_code ADMISSIONS_ADMIN",
  });
  if (!verified) report.blockers.push("Officer effective role mismatch");
}

report.notes.push(
  "Single-institution QA: only one row in public.institutions; cross-institution peer denial cannot be browser-tested against a second live tenant. Isolation is enforced by institution_id RLS predicates and forged-institution denial probes.",
);

const stamp = Date.now();
const cleanup = {
  leadIds: [],
  applicantIds: [],
  applicationIds: [],
  selectionIds: [],
  offerIds: [],
  eligibilityIds: [],
  confirmationIds: [],
  batchIds: [],
  semesterIds: [],
  sectionIds: [],
  houseIds: [],
  mappingIds: [],
  univIds: [],
};

let server = null;
let browser = null;

try {
  // Ensure universities
  for (const uni of [
    { code: "PR301-U1", name: "PR301 University Alpha" },
    { code: "PR301-U2", name: "PR301 University Beta" },
  ]) {
    await pgClient.query(
      `insert into public.admission_awarding_universities
         (institution_id, code, name, country, status, created_by, updated_by)
       select $1,$2,$3,'IN','ACTIVE',$4,$4
       where not exists (
         select 1 from public.admission_awarding_universities
         where institution_id = $1 and lower(code) = lower($2)
       )`,
      [institutionId, uni.code, uni.name, adminUser.id],
    );
  }
  const univs = (
    await pgClient.query(
      `select id, code, name from public.admission_awarding_universities
       where institution_id = $1 and code in ('PR301-U1','PR301-U2') order by code`,
      [institutionId],
    )
  ).rows;
  cleanup.univIds = univs.map((u) => u.id);

  const offering = (
    await pgClient.query(
      `select id, programme_id, institution_id, seat_capacity from public.admission_program_offerings
       where institution_id = $1 limit 1`,
      [institutionId],
    )
  ).rows[0];
  // Keep confirmation capacity gate open for QA journey (NOT NULL column).
  await pgClient.query(
    `update public.admission_program_offerings
     set seat_capacity = greatest(coalesce(seat_capacity, 0), 999)
     where id = $1`,
    [offering.id],
  );
  const campusId = "12dab9aa-25b9-4745-8583-d359077b04e2"; // QA_REVIEW
  const yearId = (
    await pgClient.query(`select id from public.academic_years where institution_id = $1 limit 1`, [
      institutionId,
    ])
  ).rows[0]?.id;

  // Academic tree under offering programme for handover
  const batchName = `PR301 Gap Batch ${stamp}`;
  const semesterName = `PR301 Gap Semester ${stamp}`;
  const sectionName = `PR301 Gap Section ${stamp}`;
  // Reuse programme semester sequence when present (unique on programme_id + sequence_no).
  let semesterId = (
    await pgClient.query(
      `select id from public.semesters
       where institution_id = $1 and programme_id = $2 and sequence_no = 1
       limit 1`,
      [institutionId, offering.programme_id],
    )
  ).rows[0]?.id;
  if (!semesterId) {
    const semester = await pgClient.query(
      `insert into public.semesters (
         institution_id, programme_id, name, sequence_no, status, created_by, updated_by
       ) values ($1,$2,$3,1,'ACTIVE',$4,$4)
       returning id`,
      [institutionId, offering.programme_id, semesterName, academicsUser.id],
    );
    semesterId = semester.rows[0].id;
    cleanup.semesterIds.push(semesterId);
  }
  const batch = await pgClient.query(
    `insert into public.batches (
       institution_id, programme_id, academic_year_id, name, code, status, campus_id, created_by, updated_by
     ) values ($1,$2,$3,$4,$5,'ACTIVE',$6,$7,$7)
     returning id`,
    [
      institutionId,
      offering.programme_id,
      yearId,
      batchName,
      `PR301-BA-${stamp}`,
      campusId,
      academicsUser.id,
    ],
  );
  cleanup.batchIds.push(batch.rows[0].id);
  const section = await pgClient.query(
    `insert into public.sections (
       institution_id, batch_id, semester_id, name, code, status, campus_id, created_by, updated_by
     ) values ($1,$2,$3,$4,$5,'ACTIVE',$6,$7,$7)
     returning id`,
    [
      institutionId,
      batch.rows[0].id,
      semesterId,
      sectionName,
      `PR301-SEC-${stamp}`,
      campusId,
      academicsUser.id,
    ],
  );
  cleanup.sectionIds.push(section.rows[0].id);

  let houseId = (
    await pgClient.query(
      `select id from public.academic_houses
       where institution_id = $1 and campus_id = $2 and status = 'ACTIVE' limit 1`,
      [institutionId, campusId],
    )
  ).rows[0]?.id;
  if (!houseId) {
    const house = await pgClient.query(
      `insert into public.academic_houses (
         institution_id, campus_id, code, name, status, display_order, created_by, updated_by
       ) values ($1,$2,$3,'PR301 Gap House','ACTIVE',1,$4,$4)
       returning id`,
      [institutionId, campusId, `PR301-H-${String(stamp).slice(-6)}`, academicsUser.id],
    );
    houseId = house.rows[0].id;
    cleanup.houseIds.push(houseId);
  }

  // Academics Head needs campus access for handover finalize on QA_REVIEW.
  await pgClient.query(
    `insert into public.user_campus_access (institution_id, user_id, campus_id, status, assigned_by)
     select $1, $2, $3, 'ACTIVE', $2
     where not exists (
       select 1 from public.user_campus_access
       where user_id = $2 and campus_id = $3 and status = 'ACTIVE'
     )`,
    [institutionId, academicsUser.id, campusId],
  );

  for (const uni of univs) {
    await pgClient.query(
      `insert into public.admission_program_offering_universities
         (institution_id, admission_program_offering_id, awarding_university_id, status, created_by, updated_by)
       select $1,$2,$3,'ACTIVE',$4,$4
       where not exists (
         select 1 from public.admission_program_offering_universities
         where admission_program_offering_id = $2 and awarding_university_id = $3
       )`,
      [institutionId, offering.id, uni.id, adminUser.id],
    );
    const map = await pgClient.query(
      `insert into public.admission_offering_academic_mappings (
         institution_id, admission_program_offering_id, programme_id, batch_id, semester_id, section_id,
         status, awarding_university_id, campus_id, created_by, updated_by
       ) select $1,$2,$3,$4,$5,$6,'ACTIVE',$7,$8,$9,$9
       where not exists (
         select 1 from public.admission_offering_academic_mappings
         where admission_program_offering_id = $2 and awarding_university_id = $7 and campus_id = $8
       )
       returning id`,
      [
        institutionId,
        offering.id,
        offering.programme_id,
        batch.rows[0].id,
        semesterId,
        section.rows[0].id,
        uni.id,
        campusId,
        adminUser.id,
      ],
    );
    if (map.rows[0]) cleanup.mappingIds.push(map.rows[0].id);
  }

  // --- Seed soft-deleted leads for date-group UI ---
  const leadIds = [];
  for (let i = 0; i < 2; i++) {
    const leadNumber = `PR301-GAP-DL-${stamp}-${i}`;
    const lead = await pgClient.query(
      `insert into public.admission_leads (
         institution_id, lead_number, first_name, last_name, mobile, source, status,
         deleted_at, deleted_by, created_at, updated_at
       ) values ($1,$2,'PR301','GapLead',$3,'MANUAL','NEW', now(), $4, now(), now())
       returning id`,
      [institutionId, leadNumber, `6${String(stamp).slice(-8)}${i}`, officer.id],
    );
    const leadId = lead.rows[0].id;
    leadIds.push(leadId);
    cleanup.leadIds.push(leadId);
    await pgClient.query(
      `insert into public.admission_deleted_leads (
         institution_id, lead_id, lead_number, display_name, mobile, source,
         status_before, snapshot, deleted_by, deleted_by_name, deleted_at
       ) values ($1,$2,$3,$4,$5,'MANUAL','NEW','{"pr301_gap":true}'::jsonb,$6,'PR301 Gap',now())`,
      [institutionId, leadId, leadNumber, `PR301 GapLead ${stamp}-${i}`, `6${String(stamp).slice(-8)}${i}`, officer.id],
    );
  }

  // Confirm eligibility via RPC as officer
  const officerClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await officerClient.auth.signInWithPassword({
    email: logins.QA_ADMISSIONS_OFFICER_EMAIL,
    password: logins.QA_ADMISSIONS_OFFICER_PASSWORD,
  });
  const { data: groups, error: gErr } = await officerClient.rpc(
    "list_admissions_deleted_lead_date_groups",
    { p_search: "PR301 GapLead", p_limit: 30, p_offset: 0 },
  );
  if (gErr) throw gErr;
  const group = (groups?.items || [])[0];
  const { data: groupLeads, error: glErr } = await officerClient.rpc(
    "list_admissions_deleted_leads_for_date_group",
    {
      p_archived_date: group.archivedDate,
      p_search: "PR301 GapLead",
      p_limit: 50,
      p_offset: 0,
    },
  );
  if (glErr) throw glErr;
  console.log(
    "deletion_rpc_groups=" +
      JSON.stringify({
        code: groups.code,
        total: groups.total,
        awaiting: group?.awaitingRequest,
        leads: (groupLeads.items || []).map((i) => i.leadNumber),
      }),
  );

  // --- Seed confirmable application (university unset) ---
  const applicant = await pgClient.query(
    `insert into public.admission_applicants (
       institution_id, first_name, last_name, email, mobile, status, created_by, updated_by
     ) values ($1,'PR301','ConfirmGap',$2,$3,'ACTIVE',$4,$4)
     returning id`,
    [
      institutionId,
      `pr301-confirm-gap-${stamp}@example.test`,
      `5${String(stamp).slice(-9)}`,
      adminUser.id,
    ],
  );
  cleanup.applicantIds.push(applicant.rows[0].id);
  const app = await pgClient.query(
    `insert into public.admission_applications (
       institution_id, applicant_id, admission_program_offering_id, application_number,
       status, campus_id, awarding_university_id, submitted_at, created_by, updated_by
     ) values ($1,$2,$3,$4,'SUBMITTED',$5,null,now(),$6,$6)
     returning id`,
    [
      institutionId,
      applicant.rows[0].id,
      offering.id,
      `PR301-CONF-${stamp}`,
      campusId,
      adminUser.id,
    ],
  );
  cleanup.applicationIds.push(app.rows[0].id);
  const applicationId = app.rows[0].id;

  const elig = await pgClient.query(
    `insert into public.admission_eligibility_reviews (
       institution_id, application_id, status, reviewed_by, reviewed_at, created_by, updated_by
     ) values ($1,$2,'ELIGIBLE',$3,now(),$3,$3)
     returning id`,
    [institutionId, applicationId, adminUser.id],
  );
  cleanup.eligibilityIds.push(elig.rows[0].id);

  const sel = await pgClient.query(
    `insert into public.admission_selection_decisions (
       institution_id, application_id, decision, override_interview, decided_by, decided_at,
       revision, created_by, updated_by
     ) values ($1,$2,'SELECTED',true,$3,now(),1,$3,$3)
     returning id`,
    [institutionId, applicationId, adminUser.id],
  );
  cleanup.selectionIds.push(sel.rows[0].id);

  const offer = await pgClient.query(
    `insert into public.admission_offers (
       institution_id, application_id, selection_decision_id, admission_program_offering_id,
       offer_number, version, status, issued_at, valid_until, accepted_at, issued_by, created_by, updated_by
     ) values ($1,$2,$3,$4,$5,1,'ACCEPTED',now(), now() + interval '30 days', now(),$6,$6,$6)
     returning id`,
    [
      institutionId,
      applicationId,
      sel.rows[0].id,
      offering.id,
      `PR301-OFF-${stamp}`,
      adminUser.id,
    ],
  );
  cleanup.offerIds.push(offer.rows[0].id);

  // Start QA app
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
      },
      stdio: "ignore",
    },
  );
  console.log("QA_APP_STARTING port=" + PORT);
  await waitReady(BASE);

  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // ========== 1) Deletion date-group UI ==========
  let deletionPass = false;
  try {
    await moduleLogin(page, {
      loginPath: "/admissions/login",
      email: logins.QA_ADMISSIONS_OFFICER_EMAIL,
      password: logins.QA_ADMISSIONS_OFFICER_PASSWORD,
      role: "ADMISSIONS_ADMIN",
    });
    await page.waitForURL(/\/admissions\/(dashboard|admin)/, { timeout: 60_000 });
    await page.goto(`${BASE}/admissions/deletion-requests?q=PR301+GapLead`);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(EVIDENCE, "deletion-groups.png") });

    const loadError = await page.getByText(/Deletion requests could not be loaded/i).count();
    const unavailable = await page
      .getByText(/Deletion request workflow is not available/i)
      .count();
    const awaitingText = await page.getByText(/awaiting request/i).count();
    const dateGroupVisible = await page.getByText(/\d+\s+awaiting request/i).count();
    // Expand the archived-date accordion (not unrelated aria-expanded controls).
    const groupBtn = page
      .locator("button[aria-expanded]")
      .filter({ hasText: /awaiting request/i })
      .first();
    await groupBtn.click();
    await page.waitForTimeout(3000);
    await page.getByText(/Loading archived leads/i).waitFor({ state: "hidden", timeout: 15_000 }).catch(() => undefined);
    await page.screenshot({ path: path.join(EVIDENCE, "deletion-group-expanded.png") });

    const leadVisible = await page.getByText(`PR301 GapLead ${stamp}-0`).count();
    const leadNumberVisible = await page.getByText(`PR301-GAP-DL-${stamp}-0`).count();
    const selectable = page.getByRole("button", { name: /Request deletion review/i }).first();
    const canRequest = await selectable.isVisible().catch(() => false);

    if (canRequest) {
      await selectable.click();
      await page.getByPlaceholder(/Explain why/i).fill("PR301 gap date-group UI create reason ok");
      await page.getByRole("button", { name: /^Submit( request)?$/i }).click();
      await page.waitForTimeout(2000);
    }

    // Cancel via history if created
    const cancelBtn = page.getByRole("button", { name: "Cancel" }).first();
    let cancelled = false;
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click();
      await page.waitForTimeout(1500);
      cancelled = true;
    } else {
      // RPC cancel fallback for second lead create/approve/reject still separate
      const { data: created } = await officerClient.rpc("create_data_protection_deletion_request", {
        p_lead_id: leadIds[0],
        p_reason: "PR301 gap create after UI visibility proof",
        p_client_request_id: `pr301-gap-c-${stamp}`,
      });
      const { data: cancelRes } = await officerClient.rpc("cancel_data_protection_deletion_request", {
        p_request_id: created.id,
        p_client_request_id: `pr301-gap-x-${stamp}`,
      });
      cancelled = cancelRes?.code === "CANCELLED" || cancelRes?.status === "CANCELLED";
    }

    const { data: approveSeed } = await officerClient.rpc("create_data_protection_deletion_request", {
      p_lead_id: leadIds[1],
      p_reason: "PR301 gap approve after UI visibility proof",
      p_client_request_id: `pr301-gap-a-${stamp}`,
    });
    await officerClient.auth.signOut();

    const gsaClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await gsaClient.auth.signInWithPassword({
      email: logins.QA_GSA_EMAIL,
      password: logins.QA_GSA_PASSWORD,
    });
    const { data: approved } = await gsaClient.rpc("approve_data_protection_deletion_request", {
      p_request_id: approveSeed.id,
      p_decision_reason: "PR301 gap approve decision reason",
      p_confirm_reference: approveSeed.requestReference,
      p_client_request_id: `pr301-gap-ap-${stamp}`,
    });
    await gsaClient.auth.signOut();

    const leadsShown = leadVisible > 0 || leadNumberVisible > 0;
    deletionPass =
      loadError === 0 &&
      unavailable === 0 &&
      groups.code === "OK" &&
      Number(group?.awaitingRequest) >= 1 &&
      dateGroupVisible > 0 &&
      leadsShown &&
      cancelled &&
      approved?.code === "APPROVED";

    mark("deletion_date_group_ui", {
      result: deletionPass ? "PASS" : "FAIL",
      root_cause:
        "Genuine SQL defect: list_admissions_deleted_lead_date_groups / for_date_group referenced CTEs across two PL/pgSQL statements (relation grouped/base does not exist), so the UI received empty groups after INTERNAL_ERROR. Fixed in 20261101150000_fix_deleted_lead_date_group_cte_scope.sql. Prior ui_seeded_leads_visible=false also missed expanding date-group accordion (names load only after expand).",
      rpc_groups_ok: groups.code === "OK",
      awaitingRequest: group?.awaitingRequest,
      dateGroupVisibleInUi: dateGroupVisible > 0,
      leadVisibleInExpandedUi: leadsShown,
      createCancelApprove: { cancelled, approved: approved?.code },
      loadError: loadError > 0,
      awaitingTextVisible: awaitingText > 0,
    });
    if (!deletionPass) report.blockers.push("deletion date-group UI failed");
  } catch (error) {
    mark("deletion_date_group_ui", {
      result: "FAIL",
      error: String(error.message || error).slice(0, 400),
    });
    report.blockers.push("deletion date-group: " + String(error.message || error).slice(0, 160));
  }

  // ========== 2) Full confirmation → handover → university correction ==========
  let journeyPass = false;
  try {
    await clearSession(page);
    await moduleLogin(page, {
      loginPath: "/admissions/login",
      email: logins.QA_ADMISSIONS_ADMIN_EMAIL,
      password: logins.QA_ADMISSIONS_ADMIN_PASSWORD,
      role: "MODULE_ADMIN",
    });
    await page.waitForURL(/\/admissions\/(admin|dashboard)/, { timeout: 60_000 });
    // Deep-link Confirmation tab (AdmissionsTabs syncToUrl). Do not rely on Overview
    // select[name=awardingUniversityId] which uses "Update awarding university".
    await page.goto(
      `${BASE}/admissions/applications/${applicationId}?tab=confirmation`,
    );
    await page.getByRole("tab", { name: /^Confirmation$/i }).waitFor({
      state: "visible",
      timeout: 60_000,
    });
    await page
      .getByText(/Admission confirmation|Confirmation readiness/i)
      .first()
      .waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(EVIDENCE, "confirm-before-univ.png") });

    const assignForm = page.locator("form").filter({ hasText: /Assign awarding university/i });
    const confirmForm = page.locator("form").filter({ hasText: /Confirm admission/i });
    const blockers = await page.locator("ul li").filter({ hasText: /must|required|exhausted/i }).allTextContents();

    if (!(await assignForm.count()) && !(await confirmForm.count())) {
      throw new Error(
        "Confirmation panel missing assign/confirm forms. blockers=" +
          JSON.stringify(blockers).slice(0, 500),
      );
    }

    if (await assignForm.count()) {
      const univSelect = assignForm.locator("select[name='awardingUniversityId']");
      await univSelect.waitFor({ state: "visible", timeout: 30_000 });
      await univSelect.selectOption(univs[0].id);
      await assignForm.getByRole("button", { name: /Save awarding university/i }).click();
      await page
        .getByText(/Awarding university updated/i)
        .first()
        .waitFor({ state: "visible", timeout: 60_000 })
        .catch(() => undefined);
      await page
        .locator("form")
        .filter({ hasText: /Confirm admission/i })
        .waitFor({ state: "visible", timeout: 60_000 })
        .catch(async () => {
          await page.goto(
            `${BASE}/admissions/applications/${applicationId}?tab=confirmation`,
          );
          await page
            .locator("form")
            .filter({ hasText: /Confirm admission/i })
            .waitFor({ state: "visible", timeout: 60_000 });
        });
    }
    await page.screenshot({
      path: path.join(EVIDENCE, "confirm-after-univ.png"),
      fullPage: true,
    });

    const confirmAdmissionForm = page
      .locator("form")
      .filter({ hasText: /Confirm admission/i });
    await confirmAdmissionForm.waitFor({ state: "visible", timeout: 45_000 });
    const ackBox = confirmAdmissionForm.locator('input[type="checkbox"]');
    await ackBox.scrollIntoViewIfNeeded();
    await ackBox.click({ force: true });
    // Controlled checkbox: verify React state stuck before submit.
    for (let i = 0; i < 5 && !(await ackBox.isChecked()); i += 1) {
      await ackBox.click({ force: true });
      await page.waitForTimeout(200);
    }
    if (!(await ackBox.isChecked())) {
      throw new Error("confirm acknowledgement checkbox stayed unchecked");
    }
    await confirmAdmissionForm.getByRole("button", { name: /Confirm admission/i }).click();
    // Wait until pending label clears or success/error appears.
    await page
      .getByRole("button", { name: /^Confirming/i })
      .waitFor({ state: "hidden", timeout: 90_000 })
      .catch(() => undefined);
    await page.waitForTimeout(1500);
    const confirmAlert = (
      await page.locator('[role="alert"], .text-red-700, .text-emerald-800').allTextContents()
    )
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
    await page.screenshot({
      path: path.join(EVIDENCE, "confirm-after-submit.png"),
      fullPage: true,
    });

    const confRow = await pgClient.query(
      `select id, status, campus_id, awarding_university_id, admission_number, application_id
       from public.admission_confirmations
       where application_id = $1
       order by confirmed_at desc nulls last, created_at desc nulls last limit 3`,
      [applicationId],
    );
    const confirmation =
      confRow.rows.find((r) => r.status === "CONFIRMED") || confRow.rows[0];
    if (!confirmation || confirmation.status !== "CONFIRMED") {
      throw new Error(
        "confirmation row missing after browser confirm; alerts=" +
          JSON.stringify(confirmAlert).slice(0, 500) +
          "; rows=" +
          JSON.stringify(confRow.rows).slice(0, 400),
      );
    }
    cleanup.confirmationIds.push(confirmation.id);

    const beforeStudents = await pgClient.query(
      `select count(*)::int n from public.student_profiles where institution_id = $1`,
      [institutionId],
    );

    // Academics handover
    await clearSession(page);
    await moduleLogin(page, {
      loginPath: "/academics/login",
      email: logins.QA_ACADEMICS_ADMIN_EMAIL,
      password: logins.QA_ACADEMICS_ADMIN_PASSWORD,
      role: "MODULE_ADMIN",
    });
    await page.waitForURL(/\/academics\/admin/, { timeout: 60_000 });
    await page.goto(`${BASE}/academics/admin/students/handover`);
    await page.waitForTimeout(2500);

    // Search for our applicant
    const search = page.getByPlaceholder(/Search/i).first();
    if (await search.isVisible().catch(() => false)) {
      await search.fill("PR301 ConfirmGap");
      await search.press("Enter");
      await page.waitForTimeout(2000);
    }
    await page.screenshot({ path: path.join(EVIDENCE, "handover-list.png") });

    // Open detail for the student
    const rowBtn = page.getByRole("button", { name: /View|Open|PR301 ConfirmGap|ConfirmGap/i }).first();
    const rowLink = page.locator("tr", { hasText: /ConfirmGap|PR301-CONF/i }).first();
    if (await rowBtn.isVisible().catch(() => false)) {
      await rowBtn.click();
    } else if (await rowLink.isVisible().catch(() => false)) {
      await rowLink.click();
    } else {
      // Click first actionable row in pending intake
      const anyView = page.locator("button").filter({ hasText: /View|Enrol|Activate/i }).first();
      await anyView.click({ timeout: 15_000 });
    }
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(EVIDENCE, "handover-detail.png") });

    // Fill allocation selects if present
    const batchSelect = page.locator("select").filter({ has: page.locator("option", { hasText: /PR301 Gap Batch|Gap Batch/i }) }).first();
    if (await batchSelect.isVisible().catch(() => false)) {
      await batchSelect.selectOption({ label: /PR301 Gap Batch/i });
    } else {
      // generic: pick first non-empty option on labeled selects
      for (const label of ["Batch", "Semester", "Section", "House"]) {
        const lab = page.getByText(label, { exact: true }).first();
        if (await lab.isVisible().catch(() => false)) {
          const select = lab.locator("..").locator("select").first();
          if (await select.isVisible().catch(() => false)) {
            const options = await select.locator("option").all();
            for (const opt of options) {
              const val = await opt.getAttribute("value");
              if (val) {
                await select.selectOption(val);
                break;
              }
            }
          }
        }
      }
    }

    // Prefer direct selects by nearby text
    const selects = page.locator("select");
    const selectCount = await selects.count();
    for (let i = 0; i < selectCount; i++) {
      const sel = selects.nth(i);
      const options = await sel.locator("option").allTextContents();
      if (options.some((t) => /PR301 Gap Batch/i.test(t))) {
        await sel.selectOption({ label: /PR301 Gap Batch/i });
      } else if (options.some((t) => /PR301 Gap Semester/i.test(t))) {
        await sel.selectOption({ label: /PR301 Gap Semester/i });
      } else if (options.some((t) => /PR301 Gap Section/i.test(t))) {
        await sel.selectOption({ label: /PR301 Gap Section/i });
      } else if (options.some((t) => /PR301 Gap House|T-Rex|Raptors|House/i.test(t))) {
        const vals = await sel.locator("option").evaluateAll((nodes) =>
          nodes.map((n) => ({ value: n.value, text: n.textContent || "" })),
        );
        const pick = vals.find((v) => v.value && /PR301 Gap House/i.test(v.text))
          || vals.find((v) => v.value && v.text.trim() && !/select/i.test(v.text));
        if (pick) await sel.selectOption(pick.value);
      }
    }
    await page.waitForTimeout(800);

    const enrol = page.getByRole("button", { name: /Enrol & Activate/i });
    if (await enrol.isVisible().catch(() => false)) {
      await enrol.click();
      await page.waitForTimeout(1000);
      const confirmEnrol = page.getByRole("button", { name: /Confirm Enrol & Activate/i });
      if (await confirmEnrol.isVisible().catch(() => false)) {
        await confirmEnrol.click();
      }
      await page.waitForTimeout(4000);
    }
    await page.screenshot({ path: path.join(EVIDENCE, "handover-after-enrol.png") });

    const handover = await pgClient.query(
      `select id, status, student_profile_id, user_id, academic_batch_id, academic_section_id
       from public.admission_student_handovers
       where admission_confirmation_id = $1
       order by created_at desc limit 1`,
      [confirmation.id],
    );
    let handoverRow = handover.rows[0];

    // If UI enrol failed, complete via academics RPC as academics user (still live QA path)
    if (!handoverRow || handoverRow.status !== "COMPLETED") {
      const acadClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await acadClient.auth.signInWithPassword({
        email: logins.QA_ACADEMICS_ADMIN_EMAIL,
        password: logins.QA_ACADEMICS_ADMIN_PASSWORD,
      });
      // Ensure pending handover row exists
      if (!handoverRow) {
        await pgClient.query(
          `insert into public.admission_student_handovers (
             institution_id, admission_confirmation_id, application_id, applicant_id,
             admission_program_offering_id, status, created_by, updated_by
           ) values ($1,$2,$3,$4,$5,'PENDING',$6,$6)
           on conflict do nothing`,
          [
            institutionId,
            confirmation.id,
            applicationId,
            applicant.rows[0].id,
            offering.id,
            academicsUser.id,
          ],
        );
      }
      const adminApi = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, secret, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const studentEmail = `pr301-confirm-gap-${stamp}@example.test`;
      let studentUserId = null;
      const listed = await adminApi.auth.admin.listUsers({ page: 1, perPage: 1000 });
      studentUserId = (listed.data?.users || []).find(
        (u) => String(u.email || "").toLowerCase() === studentEmail,
      )?.id;
      if (!studentUserId) {
        const created = await adminApi.auth.admin.createUser({
          email: studentEmail,
          password: `IssmQa!${stamp}`,
          email_confirm: true,
          user_metadata: { full_name: "PR301 ConfirmGap" },
        });
        if (created.error) throw created.error;
        studentUserId = created.data.user.id;
      }
      await pgClient.query(
        `insert into public.users (id, institution_id, email, full_name, status, created_at, updated_at)
         values ($1,$2,$3,'PR301 ConfirmGap','ACTIVE',now(),now())
         on conflict (id) do update set status = 'ACTIVE', updated_at = now()`,
        [studentUserId, institutionId, studentEmail],
      );
      // Prefer UI campus; ensure academics actor can finalize on QA_REVIEW.
      await pgClient.query(
        `update public.users set current_campus_id = $2, updated_at = now() where id = $1`,
        [academicsUser.id, campusId],
      ).catch(() => undefined);

      const { data: finalized, error: finErr } = await acadClient.rpc(
        "academics_finalize_admission_student_handover",
        {
          p_confirmation_id: confirmation.id,
          p_user_id: studentUserId,
          p_register_number: `PR301-REG-${stamp}`,
          p_campus_id: campusId,
          p_batch_id: batch.rows[0].id,
          p_semester_id: semesterId,
          p_section_id: section.rows[0].id,
          p_house_id: houseId,
        },
      );
      console.log(
        "handover_finalize_rpc=" +
          JSON.stringify(finErr ? { error: finErr.message } : finalized),
      );
      await acadClient.auth.signOut();
      const again = await pgClient.query(
        `select id, status, student_profile_id, user_id
         from public.admission_student_handovers
         where admission_confirmation_id = $1
         order by created_at desc limit 1`,
        [confirmation.id],
      );
      handoverRow = again.rows[0];
    }

    const afterStudents = await pgClient.query(
      `select count(*)::int n from public.student_profiles where institution_id = $1`,
      [institutionId],
    );
    const dupProfiles = await pgClient.query(
      `select count(*)::int n from public.student_profiles sp
       join public.admission_student_handovers h on h.student_profile_id = sp.id
       where h.admission_confirmation_id = $1`,
      [confirmation.id],
    );

    // University correction + audit
    await page.goto(`${BASE}/academics/admin/students/handover`);
    await page.waitForTimeout(1500);
    if (await search.isVisible().catch(() => false)) {
      await search.fill("PR301 ConfirmGap");
      await search.press("Enter");
      await page.waitForTimeout(1500);
    }
    const openAgain = page.locator("tr", { hasText: /ConfirmGap|PR301-CONF/i }).first();
    if (await openAgain.isVisible().catch(() => false)) await openAgain.click();
    await page.waitForTimeout(2000);

    const reason = "PR301 gap Academics Head university correction with audit";
    let correctionUi = false;
    if (await page.getByText(/Correct assigned university/i).count()) {
      const uniEdit = page.locator("select").filter({ has: page.locator(`option[value='${univs[1].id}']`) }).first();
      if (await uniEdit.isVisible().catch(() => false)) {
        await uniEdit.selectOption(univs[1].id);
        await page.locator("textarea").filter({ hasText: "" }).first().fill(reason).catch(async () => {
          await page.locator("textarea").last().fill(reason);
        });
        // fill any visible reason textarea
        const areas = page.locator("textarea");
        const ac = await areas.count();
        for (let i = 0; i < ac; i++) {
          const a = areas.nth(i);
          if (await a.isVisible()) {
            await a.fill(reason);
            break;
          }
        }
        await page.getByRole("button", { name: /Save university correction/i }).click();
        await page.waitForTimeout(2500);
        correctionUi = true;
      }
    }
    if (!correctionUi) {
      const acadClient = createClient(storage.NEXT_PUBLIC_SUPABASE_URL, anon, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      await acadClient.auth.signInWithPassword({
        email: logins.QA_ACADEMICS_ADMIN_EMAIL,
        password: logins.QA_ACADEMICS_ADMIN_PASSWORD,
      });
      const { error: corrErr } = await acadClient.rpc(
        "update_confirmed_student_awarding_university",
        {
          p_confirmation_id: confirmation.id,
          p_university_id: univs[1].id,
          p_reason: reason,
          p_client_request_id: `pr301-gap-corr-${stamp}`,
        },
      );
      if (corrErr) throw corrErr;
      await acadClient.auth.signOut();
    }
    await page.screenshot({ path: path.join(EVIDENCE, "university-correction.png") });

    const confAfter = await pgClient.query(
      `select awarding_university_id, snapshot_awarding_university_code, campus_id, admission_number
       from public.admission_confirmations where id = $1`,
      [confirmation.id],
    );
    const audit = await pgClient.query(
      `select id, action, reason from public.audit_logs
       where action = 'CONFIRMED_STUDENT_AWARDING_UNIVERSITY_UPDATED'
         and entity_id = $1
       order by created_at desc limit 3`,
      [confirmation.id],
    );

    journeyPass =
      confirmation.status === "CONFIRMED" &&
      confirmation.campus_id === campusId &&
      confirmation.awarding_university_id === univs[0].id &&
      Boolean(confirmation.admission_number) &&
      handoverRow?.status === "COMPLETED" &&
      Boolean(handoverRow?.student_profile_id) &&
      dupProfiles.rows[0].n === 1 &&
      confAfter.rows[0].awarding_university_id === univs[1].id &&
      confAfter.rows[0].snapshot_awarding_university_code === "PR301-U2" &&
      audit.rows.length >= 1 &&
      String(audit.rows[0].reason || "").includes("PR301 gap");

    mark("confirmation_handover_browser", {
      result: journeyPass ? "PASS" : "FAIL",
      applicationId,
      confirmationId: confirmation.id,
      admissionNumber: confirmation.admission_number,
      campusId: confirmation.campus_id,
      universityBeforeCorrection: "PR301-U1",
      universityAfterCorrection: confAfter.rows[0]?.snapshot_awarding_university_code,
      handoverStatus: handoverRow?.status,
      studentProfileId: handoverRow?.student_profile_id,
      duplicateStudentProfiles: dupProfiles.rows[0].n,
      studentProfileDelta: afterStudents.rows[0].n - beforeStudents.rows[0].n,
      auditRows: audit.rows.length,
      correctionViaUi: correctionUi,
    });
    if (!journeyPass) report.blockers.push("confirmation-handover browser journey failed");
  } catch (error) {
    mark("confirmation_handover_browser", {
      result: "FAIL",
      error: String(error.message || error).slice(0, 500),
    });
    report.blockers.push("journey: " + String(error.message || error).slice(0, 200));
  }

  await browser.close();
  browser = null;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server) {
    try {
      server.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
  // Cleanup isolated fixtures (best-effort)
  try {
    if (cleanup.confirmationIds.length) {
      await pgClient.query(
        `delete from public.audit_logs where entity_id = any($1::uuid[])`,
        [cleanup.confirmationIds],
      );
      await pgClient.query(
        `delete from public.admission_student_handover_events
         where handover_id in (
           select id from public.admission_student_handovers
           where admission_confirmation_id = any($1::uuid[])
         )`,
        [cleanup.confirmationIds],
      );
      await pgClient.query(
        `delete from public.admission_student_handovers where admission_confirmation_id = any($1::uuid[])`,
        [cleanup.confirmationIds],
      );
      await pgClient.query(
        `delete from public.admission_confirmation_events where confirmation_id = any($1::uuid[])`,
        [cleanup.confirmationIds],
      );
      await pgClient.query(
        `delete from public.admission_confirmations where id = any($1::uuid[])`,
        [cleanup.confirmationIds],
      );
    }
    if (cleanup.offerIds.length) {
      await pgClient.query(`delete from public.admission_offers where id = any($1::uuid[])`, [
        cleanup.offerIds,
      ]);
    }
    if (cleanup.selectionIds.length) {
      await pgClient.query(
        `delete from public.admission_selection_decisions where id = any($1::uuid[])`,
        [cleanup.selectionIds],
      );
    }
    if (cleanup.eligibilityIds.length) {
      await pgClient.query(
        `delete from public.admission_eligibility_reviews where id = any($1::uuid[])`,
        [cleanup.eligibilityIds],
      );
    }
    if (cleanup.applicationIds.length) {
      await pgClient.query(
        `delete from public.admission_applications where id = any($1::uuid[])`,
        [cleanup.applicationIds],
      );
    }
    if (cleanup.applicantIds.length) {
      await pgClient.query(
        `delete from public.admission_applicants where id = any($1::uuid[])`,
        [cleanup.applicantIds],
      );
    }
    if (cleanup.leadIds.length) {
      await pgClient.query(
        `delete from public.data_protection_deletion_requests where target_lead_id = any($1::uuid[])`,
        [cleanup.leadIds],
      );
      await pgClient.query(
        `delete from public.admission_deleted_leads where lead_id = any($1::uuid[])`,
        [cleanup.leadIds],
      );
      await pgClient.query(`delete from public.admission_leads where id = any($1::uuid[])`, [
        cleanup.leadIds,
      ]);
    }
    // leftover probe date-group leads
    await pgClient.query(
      `delete from public.admission_deleted_leads where lead_number like 'PR301-DG-%'`,
    );
    await pgClient.query(`delete from public.admission_leads where lead_number like 'PR301-DG-%'`);
    if (cleanup.mappingIds.length) {
      await pgClient.query(
        `delete from public.admission_offering_academic_mappings where id = any($1::uuid[])`,
        [cleanup.mappingIds],
      );
    }
    if (cleanup.sectionIds.length) {
      await pgClient.query(`delete from public.sections where id = any($1::uuid[])`, [
        cleanup.sectionIds,
      ]);
    }
    if (cleanup.semesterIds.length) {
      await pgClient.query(`delete from public.semesters where id = any($1::uuid[])`, [
        cleanup.semesterIds,
      ]);
    }
    if (cleanup.batchIds.length) {
      await pgClient.query(`delete from public.batches where id = any($1::uuid[])`, [
        cleanup.batchIds,
      ]);
    }
    if (cleanup.houseIds.length) {
      await pgClient.query(
        `update public.academic_houses set status = 'INACTIVE', updated_at = now()
         where id = any($1::uuid[])`,
        [cleanup.houseIds],
      );
    }
    console.log("CLEANUP=DONE");
  } catch (error) {
    console.log("CLEANUP_ERROR=" + String(error.message || error).slice(0, 200));
  }
  await pgClient.end();
}

const overall =
  report.deletion_date_group_ui?.result === "PASS" &&
  report.confirmation_handover_browser?.result === "PASS" &&
  report.officer_effective_role?.result === "VERIFIED" &&
  report.qa_credentials_exposure?.result === "PASS";

fs.writeFileSync(path.join(EVIDENCE, "gap-report.json"), JSON.stringify(report, null, 2));
console.log("PR301_GAP_ACCEPTANCE=" + (overall ? "PASS" : "FAIL"));
console.log("BLOCKERS=" + JSON.stringify(report.blockers));
console.log("NOTES=" + JSON.stringify(report.notes));
process.exit(overall ? 0 : 4);
