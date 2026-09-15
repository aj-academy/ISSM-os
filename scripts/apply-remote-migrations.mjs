import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const API = `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/migrations`;

function loadLocalEnv() {
  const file = path.resolve(".env.local");
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function redact(text) {
  return String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "[REDACTED]");
}

const env = loadLocalEnv();
const token = env.SUPABASE_ACCESS_TOKEN || "";
if (!token.startsWith("sbp_")) {
  console.error("status=MISSING_PAT");
  process.exit(1);
}

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/json",
  "Content-Type": "application/json",
};

const listRes = await fetch(API, { headers });
console.log(`list_status=${listRes.status}`);
const listText = await listRes.text();
if (listRes.status !== 200) {
  console.error(redact(listText).slice(0, 400));
  process.exit(1);
}

let remote = [];
try {
  remote = JSON.parse(listText);
} catch {
  console.error("list_parse=FAIL");
  process.exit(1);
}

const remoteNames = new Set(
  (Array.isArray(remote) ? remote : []).map((row) => String(row.version ?? row.name ?? row)),
);
console.log(`remote_count=${remoteNames.size}`);
if (remoteNames.size) {
  console.log(`remote_versions=${[...remoteNames].join(",")}`);
}

const dir = path.resolve("supabase/migrations");
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

const mode = process.argv[2] || "list";
if (mode === "users") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query:
        "select u.email, u.status, r.code as role from public.users u left join public.user_roles ur on ur.user_id = u.id left join public.roles r on r.id = ur.role_id order by u.email",
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const queryText = await queryRes.text();
  if (!queryRes.ok) {
    console.error(redact(queryText).slice(0, 400));
    process.exit(1);
  }
  const rows = JSON.parse(queryText);
  console.log(`user_count=${Array.isArray(rows) ? rows.length : 0}`);
  for (const row of Array.isArray(rows) ? rows : []) {
    console.log(`label_email_host=${String(row.email || "").split("@")[1] || "none"} status=${row.status} role=${row.role}`);
  }
  process.exit(0);
}

if (mode === "authcols") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query:
        "select column_name, is_nullable, column_default from information_schema.columns where table_schema = 'auth' and table_name = 'users' order by ordinal_position",
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const queryText = await queryRes.text();
  if (!queryRes.ok) {
    console.error(redact(queryText).slice(0, 400));
    process.exit(1);
  }
  const rows = JSON.parse(queryText);
  console.log(
    (Array.isArray(rows) ? rows : [])
      .map((row) => `${row.column_name}:${row.is_nullable}`)
      .join(","),
  );
  process.exit(0);
}

if (mode === "reload") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query: "notify pgrst, 'reload schema'" }),
  });
  console.log(`reload_status=${queryRes.status}`);
  process.exit(queryRes.ok ? 0 : 1);
}

if (mode === "tables") {
  const queryRes = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      query:
        "select tablename from pg_tables where schemaname = 'public' order by tablename",
    }),
  });
  console.log(`query_status=${queryRes.status}`);
  const queryText = await queryRes.text();
  if (!queryRes.ok) {
    console.error(redact(queryText).slice(0, 400));
    process.exit(1);
  }
  const rows = JSON.parse(queryText);
  const names = (Array.isArray(rows) ? rows : []).map((row) => row.tablename).join(",");
  console.log(`public_tables=${names || "(none)"}`);
  process.exit(0);
}

if (mode === "apply-one") {
  const file = process.argv[3];
  if (!file || !files.includes(file)) {
    console.error("usage: apply-one <migration-file.sql>");
    process.exit(1);
  }
  const version = file.replace(/\.sql$/, "");
  const query = readFileSync(path.join(dir, file), "utf8");
  const applyRes = await fetch(API, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: version, query }),
  });
  const applyText = await applyRes.text();
  if (!applyRes.ok) {
    console.error(`apply_fail=${file}`);
    console.error(`http=${applyRes.status}`);
    console.error(redact(applyText).slice(0, 800));
    process.exit(1);
  }
  console.log(`applied=${file}`);
  process.exit(0);
}

if (mode === "list") {
  console.log(`local_files=${files.join(",")}`);
  process.exit(0);
}

if (mode !== "apply") {
  console.error("usage: list | apply | apply-one <file.sql>");
  process.exit(1);
}

for (const file of files) {
  const version = file.replace(/\.sql$/, "");
  const already =
    remoteNames.has(version) ||
    remoteNames.has(file) ||
    [...remoteNames].some((name) => name.includes(version.slice(0, 14)));
  if (already) {
    console.log(`skip=${file}`);
    continue;
  }
  const query = readFileSync(path.join(dir, file), "utf8");
  const applyRes = await fetch(API, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: version, query }),
  });
  const applyText = await applyRes.text();
  if (!applyRes.ok) {
    console.error(`apply_fail=${file}`);
    console.error(`http=${applyRes.status}`);
    console.error(redact(applyText).slice(0, 800));
    process.exit(1);
  }
  console.log(`applied=${file}`);
}

console.log("apply_status=OK");
