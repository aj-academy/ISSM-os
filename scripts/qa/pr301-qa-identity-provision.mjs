/**
 * QA-only synthetic identity provision/repair for PR #301 browser acceptance.
 * Loads ONLY .env.storage-qa.local. Writes ONLY .env.qa-pr301-logins.local.
 * Refuses production. Never prints passwords.
 *
 *   set CONFIRM_QA_PR301_IDENTITY=YES
 *   node scripts/qa/pr301-qa-identity-provision.mjs
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const STORAGE = path.join(ROOT, ".env.storage-qa.local");
const OUT = path.join(ROOT, ".env.qa-pr301-logins.local");

const TARGETS = [
  {
    email: "gsa-ui@issm.test",
    name: "QA UI Global Super Admin",
    kind: "gsa",
    envEmail: "QA_GSA_EMAIL",
    envPassword: "QA_GSA_PASSWORD",
  },
  {
    email: "admissions-admin-ui@issm.test",
    name: "QA UI Admissions Admin",
    kind: "admissions_admin",
    envEmail: "QA_ADMISSIONS_ADMIN_EMAIL",
    envPassword: "QA_ADMISSIONS_ADMIN_PASSWORD",
  },
  {
    email: "admissions-manager-ui@issm.test",
    name: "QA UI Admissions Manager",
    kind: "admissions",
    roleCode: "ADMISSIONS_MANAGER",
    envEmail: "QA_ADMISSIONS_MANAGER_EMAIL",
    envPassword: "QA_ADMISSIONS_MANAGER_PASSWORD",
  },
  {
    email: "admissions-officer-ui@issm.test",
    name: "QA UI Admissions Officer",
    kind: "admissions",
    roleCode: "ADMISSIONS_ADMIN",
    envEmail: "QA_ADMISSIONS_OFFICER_EMAIL",
    envPassword: "QA_ADMISSIONS_OFFICER_PASSWORD",
  },
  {
    email: "academics-admin-ui@issm.test",
    name: "QA UI Academics Admin",
    kind: "academics_admin",
    envEmail: "QA_ACADEMICS_ADMIN_EMAIL",
    envPassword: "QA_ACADEMICS_ADMIN_PASSWORD",
  },
];

function load(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function password() {
  return `IssmQa!${randomBytes(18).toString("base64url")}`;
}

if (process.env.CONFIRM_QA_PR301_IDENTITY !== "YES") {
  console.error("REFUSED: set CONFIRM_QA_PR301_IDENTITY=YES after owner approval");
  process.exit(1);
}

const env = load(STORAGE);
if (env.ISSM_QA_PROJECT_REF !== QA) throw new Error("QA ref mismatch");
const url = env.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const secret = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "";
const dbUrl = env.ISSM_R1_DEV_DATABASE_URL || env.ISSM_QA_DATABASE_URL || "";
if (!url.includes(QA) || url.includes(PROD) || !anon || !secret || !dbUrl.includes(QA) || dbUrl.includes(PROD)) {
  throw new Error("refused: QA credentials incomplete or production detected");
}

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const pgClient = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
await pgClient.connect();

const prior = load(OUT);
const updates = { ISSM_QA_PROJECT_REF: QA };
const results = [];

try {
  const inst = await pgClient.query(
    `select id from public.institutions order by created_at nulls last limit 1`,
  );
  const institutionId = inst.rows[0]?.id;
  if (!institutionId) throw new Error("no institution in QA");

  for (const target of TARGETS) {
    const pass = prior[target.envPassword] || password();
    const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listed.error) throw listed.error;
    let user = (listed.data.users || []).find(
      (u) => String(u.email || "").toLowerCase() === target.email,
    );
    if (!user) {
      const created = await admin.auth.admin.createUser({
        email: target.email,
        password: pass,
        email_confirm: true,
        user_metadata: { full_name: target.name },
      });
      if (created.error) throw created.error;
      user = created.data.user;
      results.push(`${target.email}=CREATED`);
    } else {
      const upd = await admin.auth.admin.updateUserById(user.id, {
        password: pass,
        email_confirm: true,
        user_metadata: { full_name: target.name },
      });
      if (upd.error) throw upd.error;
      results.push(`${target.email}=PASSWORD_SET`);
    }

    await pgClient.query(
      `insert into public.users (id, institution_id, email, full_name, status, disabled_at, created_at, updated_at)
       values ($1,$2,$3,$4,'ACTIVE',null,now(),now())
       on conflict (id) do update set
         institution_id = excluded.institution_id,
         email = excluded.email,
         full_name = excluded.full_name,
         status = 'ACTIVE',
         disabled_at = null,
         updated_at = now()`,
      [user.id, institutionId, target.email, target.name],
    );

    if (target.kind === "gsa") {
      await pgClient.query(
        `insert into public.user_roles (user_id, role_id, status, assigned_by)
         select $1, r.id, 'ACTIVE', $1
         from public.roles r
         where r.code = 'GLOBAL_SUPER_ADMIN'
         on conflict do nothing`,
        [user.id],
      );
      for (const mod of ["ADMISSIONS", "ACADEMICS"]) {
        await pgClient.query(
          `insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
           values ($1,$2,$3,'ACTIVE',$2)
           on conflict (user_id, module) do update set status = 'ACTIVE', updated_at = now()`,
          [institutionId, user.id, mod],
        );
      }
    }

    if (target.kind === "admissions_admin") {
      await pgClient.query(
        `insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
         values ($1,$2,'ADMISSIONS','ACTIVE',$2)
         on conflict (user_id, module) do update set status = 'ACTIVE', updated_at = now()`,
        [institutionId, user.id],
      );
      await pgClient.query(
        `insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
         select $1, $2, m.id, r.id, 'ACTIVE', $2
         from public.modules m, public.roles r
         where m.code = 'ADMISSIONS' and r.code = 'MODULE_ADMIN'
         on conflict (user_id, module_id, role_id) do update
           set status = 'ACTIVE', updated_at = now()`,
        [institutionId, user.id],
      );
    }

    if (target.kind === "admissions") {
      await pgClient.query(
        `insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
         values ($1,$2,'ADMISSIONS','ACTIVE',$2)
         on conflict (user_id, module) do update set status = 'ACTIVE', updated_at = now()`,
        [institutionId, user.id],
      );
      await pgClient.query(
        `insert into public.admissions_staff_memberships (
           institution_id, user_id, role_code, status, created_by, updated_by
         )
         select $1,$2,$3,'ACTIVE',$2,$2
         where not exists (
           select 1 from public.admissions_staff_memberships
           where institution_id = $1 and user_id = $2
         )`,
        [institutionId, user.id, target.roleCode],
      );
      await pgClient.query(
        `update public.admissions_staff_memberships
         set role_code = $3, status = 'ACTIVE', updated_by = $2, updated_at = now()
         where institution_id = $1 and user_id = $2`,
        [institutionId, user.id, target.roleCode],
      );
    }

    if (target.kind === "academics_admin") {
      await pgClient.query(
        `insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
         values ($1,$2,'ACADEMICS','ACTIVE',$2)
         on conflict (user_id, module) do update set status = 'ACTIVE', updated_at = now()`,
        [institutionId, user.id],
      );
      await pgClient.query(
        `insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
         select $1, $2, m.id, r.id, 'ACTIVE', $2
         from public.modules m, public.roles r
         where m.code = 'ACADEMICS' and r.code = 'MODULE_ADMIN'
         on conflict (user_id, module_id, role_id) do update
           set status = 'ACTIVE', updated_at = now()`,
        [institutionId, user.id],
      );
    }

    const { error: loginError } = await pub.auth.signInWithPassword({
      email: target.email,
      password: pass,
    });
    if (loginError) throw new Error(`login verify failed for ${target.email}`);
    await pub.auth.signOut();
    updates[target.envEmail] = target.email;
    updates[target.envPassword] = pass;
    results.push(`${target.email}=LOGIN_OK`);
  }

  const lines = [
    "# QA-only PR #301 browser logins — gitignored. Do not commit.",
    `# generated ${new Date().toISOString()}`,
    ...Object.entries(updates).map(([k, v]) => `${k}=${v}`),
    "",
  ];
  writeFileSync(OUT, lines.join("\n"), { mode: 0o600 });
  console.log("QA_IDENTITY_PROVISION=OK");
  console.log("OUT_FILE=.env.qa-pr301-logins.local");
  console.log("RESULTS=" + JSON.stringify(results));
} finally {
  await pgClient.end();
}
