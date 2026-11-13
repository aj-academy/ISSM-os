/**
 * Disposable local Postgres lab: two-institution Admissions RLS proof.
 * Never connects to Production or shared QA. Uses localhost only.
 *
 * Opt-in: ISSM_XINST_PG_LAB=1
 * Optional: ISSM_XINST_PG_PORT (default 55435)
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  openSync,
  closeSync,
} from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ENABLED = ["1", "true", "yes"].includes(
  String(process.env.ISSM_XINST_PG_LAB ?? "")
    .trim()
    .toLowerCase(),
);

const BIN = process.env.ISSM_BACKUP_PG_BIN
  ? process.env.ISSM_BACKUP_PG_BIN
  : "C:\\Users\\Dell\\AppData\\Local\\ISSM-backups\\tools\\pgsql\\bin";
const PORT = String(process.env.ISSM_XINST_PG_PORT || "55435");
const LAB_ROOT = path.resolve("D:\\ISSM ADMISSION\\pg-restore-lab\\xinst-rls-lab");
const DATA = path.join(LAB_ROOT, "data");
const DB = "issm_xinst_rls";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const LEAD_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const LEAD_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";

function run(exe: string, args: string[]) {
  const outPath = path.join(LAB_ROOT, `cmd-${Date.now()}.out`);
  mkdirSync(LAB_ROOT, { recursive: true });
  const fd = openSync(outPath, "w");
  const r = spawnSync(exe, args, { windowsHide: true, stdio: ["ignore", fd, fd], timeout: 120_000 });
  closeSync(fd);
  const out = existsSync(outPath) ? readFileSync(outPath, "utf8") : "";
  return { status: r.status ?? 1, out };
}

function psql(sql: string, database = DB) {
  const file = path.join(LAB_ROOT, `q-${Date.now()}.sql`);
  writeFileSync(file, sql);
  return run(path.join(BIN, "psql.exe"), [
    "-h",
    "127.0.0.1",
    "-p",
    PORT,
    "-U",
    "postgres",
    "-d",
    database,
    "-v",
    "ON_ERROR_STOP=1",
    "-f",
    file,
  ]);
}

function qAsApp(sql: string) {
  // Non-superuser role so FORCE RLS is enforced (postgres bypasses RLS).
  const wrapped = `SET ROLE lab_app;\n${sql}`;
  const r = run(path.join(BIN, "psql.exe"), [
    "-h",
    "127.0.0.1",
    "-p",
    PORT,
    "-U",
    "postgres",
    "-d",
    DB,
    "-t",
    "-A",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    wrapped,
  ]);
  const lines = r.out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && s !== "SET" && !s.startsWith("SET "));
  return { status: r.status ?? 1, out: r.out, value: lines[lines.length - 1] ?? "" };
}

describe.skipIf(!ENABLED)("admissions cross-institution RLS lab (disposable Postgres)", () => {
  beforeAll(() => {
    expect(existsSync(path.join(BIN, "initdb.exe")), "local pg binaries").toBe(true);
    if (existsSync(path.join(DATA, "postmaster.pid"))) {
      run(path.join(BIN, "pg_ctl.exe"), ["-D", DATA, "-m", "fast", "stop"]);
    }
    if (existsSync(DATA)) rmSync(DATA, { recursive: true, force: true });
    mkdirSync(DATA, { recursive: true });
    const init = run(path.join(BIN, "initdb.exe"), [
      "-D",
      DATA,
      "-U",
      "postgres",
      "--auth=trust",
      "--locale=C",
      "--encoding=UTF8",
    ]);
    expect(init.status).toBe(0);
    writeFileSync(
      path.join(DATA, "postgresql.auto.conf"),
      `listen_addresses='127.0.0.1'\nport=${PORT}\nfsync=off\nsynchronous_commit=off\n`,
    );
    const start = run(path.join(BIN, "pg_ctl.exe"), [
      "-D",
      DATA,
      "-l",
      path.join(LAB_ROOT, "server.log"),
      "-o",
      `-p ${PORT}`,
      "start",
    ]);
    expect(start.status).toBe(0);
    const created = psql(`CREATE DATABASE ${DB};`, "postgres");
    expect(created.status).toBe(0);

    const schema = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);

CREATE TABLE public.institutions (
  id uuid PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE public.users (
  id uuid PRIMARY KEY REFERENCES auth.users(id),
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  email text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE'
);

-- Session stubs (lab only)
DO $$ BEGIN
  CREATE ROLE lab_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE LOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.current_app_user_institution_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.institution_id FROM public.users u WHERE u.id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.current_app_user_is_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.status = 'ACTIVE'
  )
$$;

CREATE OR REPLACE FUNCTION public.is_admissions_leads_reader() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.current_app_user_is_active()
$$;

CREATE TABLE public.admission_leads (
  id uuid PRIMARY KEY,
  institution_id uuid NOT NULL REFERENCES public.institutions(id),
  lead_number text NOT NULL,
  first_name text NOT NULL
);

ALTER TABLE public.admission_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_leads FORCE ROW LEVEL SECURITY;

CREATE POLICY admission_leads_select_institution
  ON public.admission_leads
  FOR SELECT
  USING (
    institution_id = public.current_app_user_institution_id()
    AND public.is_admissions_leads_reader()
  );

CREATE POLICY admission_leads_insert_institution
  ON public.admission_leads
  FOR INSERT
  WITH CHECK (
    institution_id = public.current_app_user_institution_id()
    AND public.is_admissions_leads_reader()
  );

-- Seed synthetic A/B
INSERT INTO auth.users(id) VALUES ('${USER_A}'), ('${USER_B}');
INSERT INTO public.institutions(id, name) VALUES
  ('${INST_A}', 'Lab Institution A'),
  ('${INST_B}', 'Lab Institution B');
INSERT INTO public.users(id, institution_id, email) VALUES
  ('${USER_A}', '${INST_A}', 'manager-a@lab.issm.test'),
  ('${USER_B}', '${INST_B}', 'manager-b@lab.issm.test');
INSERT INTO public.admission_leads(id, institution_id, lead_number, first_name) VALUES
  ('${LEAD_A}', '${INST_A}', 'LAB-A-001', 'Alpha'),
  ('${LEAD_B}', '${INST_B}', 'LAB-B-001', 'Beta');

GRANT USAGE ON SCHEMA public, auth TO lab_app;
GRANT SELECT, INSERT ON public.admission_leads TO lab_app;
GRANT SELECT ON public.users, public.institutions, auth.users TO lab_app;
GRANT EXECUTE ON FUNCTION auth.uid() TO lab_app;
GRANT EXECUTE ON FUNCTION public.current_app_user_institution_id() TO lab_app;
GRANT EXECUTE ON FUNCTION public.current_app_user_is_active() TO lab_app;
GRANT EXECUTE ON FUNCTION public.is_admissions_leads_reader() TO lab_app;
`;
    const applied = psql(schema);
    expect(applied.status, applied.out).toBe(0);
  }, 180_000);

  afterAll(() => {
    if (existsSync(path.join(DATA, "postmaster.pid"))) {
      run(path.join(BIN, "pg_ctl.exe"), ["-D", DATA, "-m", "fast", "stop"]);
    }
  });

  it("positive: Institution A staff can read Institution A lead", () => {
    const res = qAsApp(`
SELECT set_config('request.jwt.claim.sub', '${USER_A}', false);
SELECT count(*)::int FROM public.admission_leads WHERE id = '${LEAD_A}';
`);
    expect(res.status).toBe(0);
    expect(res.value).toBe("1");
  });

  it("negative: Institution A staff cannot read Institution B lead", () => {
    const res = qAsApp(`
SELECT set_config('request.jwt.claim.sub', '${USER_A}', false);
SELECT count(*)::int FROM public.admission_leads WHERE id = '${LEAD_B}';
`);
    expect(res.status).toBe(0);
    expect(res.value).toBe("0");
  });

  it("negative: Institution A staff list cannot include Institution B rows", () => {
    const res = qAsApp(`
SELECT set_config('request.jwt.claim.sub', '${USER_A}', false);
SELECT coalesce(string_agg(lead_number, ',' ORDER BY lead_number), '') FROM public.admission_leads;
`);
    expect(res.status).toBe(0);
    expect(res.value).toBe("LAB-A-001");
    expect(res.value).not.toContain("LAB-B-001");
  });

  it("negative: forged insert with Institution B id is rejected for Institution A staff", () => {
    const r = psql(`
SET ROLE lab_app;
SELECT set_config('request.jwt.claim.sub', '${USER_A}', false);
INSERT INTO public.admission_leads(id, institution_id, lead_number, first_name)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9', '${INST_B}', 'FORGE-B', 'Forge');
`);
    expect(r.status).not.toBe(0);
    expect(r.out.toLowerCase()).toMatch(/policy|violat|check|permission|rls|new row/);
  });

  it("positive: Institution B staff can read only Institution B lead", () => {
    const res = qAsApp(`
SELECT set_config('request.jwt.claim.sub', '${USER_B}', false);
SELECT coalesce(string_agg(lead_number, ',' ORDER BY lead_number), '') FROM public.admission_leads;
`);
    expect(res.status).toBe(0);
    expect(res.value).toBe("LAB-B-001");
  });
});
