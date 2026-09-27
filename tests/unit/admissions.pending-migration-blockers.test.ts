import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");

function read(file: string) {
  return readFileSync(path.join(migrationsDir, file), "utf8").replace(/\r\n/g, "\n");
}

const allMigrationFiles = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

const pendingAdmissionsVersions = [
  "20260918200000",
  "20260918210000",
  "20260925120000",
  "20260925130000",
  "20260925140000",
  "20260925150000",
  "20260925160000",
  "20260925170000",
  "20260925180000",
  "20260925190000",
  "20260925200000",
  "20260925210000",
  "20260926110000",
  "20260926120100",
];

function migrationFor(version: string) {
  const file = allMigrationFiles.find((f) => f.startsWith(`${version}_`));
  if (!file) throw new Error(`missing migration ${version}`);
  return read(file);
}

function splitTopLevel(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function balancedBody(sql: string, openIndex: number): string {
  let depth = 0;
  for (let i = openIndex; i < sql.length; i += 1) {
    if (sql[i] === "(") depth += 1;
    if (sql[i] === ")") {
      depth -= 1;
      if (depth === 0) return sql.slice(openIndex + 1, i);
    }
  }
  throw new Error("unbalanced parentheses");
}

const nonColumnLeads = new Set(["constraint", "primary", "unique", "foreign", "check", "exclude"]);

/** Columns from the canonical CREATE TABLE plus every later ADD COLUMN, across all migrations. */
function canonicalColumns(table: string): Set<string> {
  const columns = new Set<string>();
  const createRe = new RegExp(`create table (?:if not exists )?public\\.${table}\\s*\\(`, "i");
  const addRe = new RegExp(
    `alter table (?:if exists )?(?:only )?public\\.${table}\\b([\\s\\S]*?);`,
    "gi",
  );
  for (const file of allMigrationFiles) {
    const sql = read(file);
    const create = createRe.exec(sql);
    if (create) {
      const body = balancedBody(sql, create.index + create[0].length - 1);
      for (const part of splitTopLevel(body)) {
        const name = part.split(/\s+/)[0]?.toLowerCase();
        if (name && !nonColumnLeads.has(name)) columns.add(name);
      }
    }
    for (const alter of sql.matchAll(addRe)) {
      for (const add of alter[1].matchAll(/add column (?:if not exists )?(\w+)/gi)) {
        columns.add(add[1].toLowerCase());
      }
    }
  }
  if (columns.size === 0) throw new Error(`table ${table} not found`);
  return columns;
}

function functionBody(sql: string, name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`function ${name} not found`);
  const bodyStart = sql.indexOf("as $$", start);
  const bodyEnd = sql.indexOf("\n$$;", bodyStart);
  return sql.slice(bodyStart, bodyEnd);
}

function aliasColumnRefs(body: string, table: string): string[] {
  const refs: string[] = [];
  const aliasRe = new RegExp(`public\\.${table}\\s+(?:as\\s+)?(\\w+)`, "gi");
  for (const alias of body.matchAll(aliasRe)) {
    const name = alias[1].toLowerCase();
    if (["where", "on", "join", "for", "set"].includes(name)) continue;
    for (const ref of body.matchAll(new RegExp(`\\b${name}\\.(\\w+)`, "g"))) {
      refs.push(ref[1].toLowerCase());
    }
  }
  return refs;
}

describe("admission_program_offerings label lookups", () => {
  const offeringColumns = canonicalColumns("admission_program_offerings");
  const programmeColumns = canonicalColumns("programmes");

  it("offerings have no name column; programmes carry the canonical name", () => {
    expect(offeringColumns.has("name")).toBe(false);
    expect(offeringColumns.has("programme_id")).toBe(true);
    expect(programmeColumns.has("name")).toBe(true);
  });

  it.each([
    ["20260925170000", "issue_admission_offer"],
    ["20260925180000", "confirm_admission"],
  ])("%s %s only references real offering and programme columns", (version, fn) => {
    const body = functionBody(migrationFor(version), fn);
    const offeringRefs = aliasColumnRefs(body, "admission_program_offerings");
    expect(offeringRefs.length).toBeGreaterThan(0);
    for (const col of offeringRefs) expect(offeringColumns.has(col), `o.${col}`).toBe(true);
    for (const col of aliasColumnRefs(body, "programmes")) {
      expect(programmeColumns.has(col), `p.${col}`).toBe(true);
    }
    expect(body).toMatch(
      /join public\.programmes p\s+on p\.id = o\.programme_id\s+and p\.institution_id = o\.institution_id/,
    );
    expect(body).toMatch(/select (o\.id, )?p\.name,/);
  });

  it("confirm_admission still locks only the offering row for capacity safety", () => {
    const body = functionBody(migrationFor("20260925180000"), "confirm_admission");
    expect(body).toContain("for update of o;");
  });
});

describe("finalize_admission_student_handover enrolment insert", () => {
  const body = functionBody(migrationFor("20260925190000"), "finalize_admission_student_handover");

  function insertColumnsAndValues(table: string) {
    const marker = `insert into public.${table} (`;
    const start = body.indexOf(marker);
    expect(start, `insert into ${table}`).toBeGreaterThanOrEqual(0);
    const columns = splitTopLevel(balancedBody(body, start + marker.length - 1)).map((c) =>
      c.toLowerCase(),
    );
    const valuesAt = body.indexOf("values (", start);
    const values = splitTopLevel(balancedBody(body, valuesAt + "values (".length - 1));
    return { columns, values };
  }

  it("inserts only canonical student_academic_enrolments columns", () => {
    const enrolmentColumns = canonicalColumns("student_academic_enrolments");
    expect(enrolmentColumns.has("updated_by")).toBe(false);
    const { columns, values } = insertColumnsAndValues("student_academic_enrolments");
    for (const col of columns) expect(enrolmentColumns.has(col), col).toBe(true);
    expect(columns).toContain("created_by");
    expect(columns).not.toContain("updated_by");
    expect(values).toHaveLength(columns.length);
  });

  it("keeps student_profiles.updated_by because that column exists", () => {
    const profileColumns = canonicalColumns("student_profiles");
    const { columns, values } = insertColumnsAndValues("student_profiles");
    for (const col of columns) expect(profileColumns.has(col), col).toBe(true);
    expect(columns).toContain("updated_by");
    expect(values).toHaveLength(columns.length);
  });
});

describe("pending Admissions table privileges", () => {
  const unsafeGrant = /\b(all|delete|truncate|trigger|references|maintain)\b/i;

  it.each(pendingAdmissionsVersions)(
    "%s revokes public, anon, and authenticated on every new table",
    (version) => {
      const sql = migrationFor(version);
      const tables = [...sql.matchAll(/^create table (?:if not exists )?public\.(\w+)/gim)].map(
        (m) => m[1],
      );
      for (const table of tables) {
        expect(sql).toContain(
          `revoke all on table public.${table} from public, anon, authenticated;`,
        );
      }
      expect(sql).not.toMatch(/^revoke all on table public\.\w+ from public, anon;/m);
      for (const grant of sql.matchAll(/^grant (.+) on table public\.(\w+) to (\w+)/gim)) {
        expect(grant[3], grant[0]).toBe("authenticated");
        expect(grant[1], grant[0]).not.toMatch(unsafeGrant);
      }
    },
  );

  it("bulk-intake tables get exact authenticated grants and no client access to round-robin state", () => {
    const sql = migrationFor("20260926110000");
    const expected: Record<string, string | null> = {
      admission_lead_import_batches: "select, insert, update",
      admission_lead_import_rows: "select, insert, update",
      admission_lead_assignment_settings: "select, insert, update",
      admission_lead_assignment_programme_rules: "select, insert, update",
      admission_lead_round_robin_state: null,
      admission_lead_assignment_events: "select, insert",
    };
    for (const [table, privileges] of Object.entries(expected)) {
      expect(sql).toContain(`alter table public.${table} force row level security;`);
      const grants = [
        ...sql.matchAll(new RegExp(`^grant (.+) on table public\\.${table} to authenticated;`, "gm")),
      ].map((m) => m[1]);
      expect(grants).toEqual(privileges ? [privileges] : []);
    }
  });

  it("CRM calls and tasks get exact authenticated grants with forced RLS", () => {
    const sql = migrationFor("20260926120100");
    const expected: Record<string, string> = {
      admission_lead_calls: "select, insert",
      admission_crm_tasks: "select, insert, update",
    };
    for (const [table, privileges] of Object.entries(expected)) {
      expect(sql).toContain(`alter table public.${table} force row level security;`);
      const grants = [
        ...sql.matchAll(new RegExp(`^grant (.+) on table public\\.${table} to authenticated;`, "gm")),
      ].map((m) => m[1]);
      expect(grants).toEqual([privileges]);
    }
  });
});

describe("admission_offer_apply_logical_expiry authorization", () => {
  it("requires Admissions selection-reader access before reading or expiring an offer", () => {
    const body = functionBody(migrationFor("20260925170000"), "admission_offer_apply_logical_expiry");
    const guard = body.indexOf("if not public.is_admissions_selection_reader() then");
    expect(guard).toBeGreaterThan(0);
    expect(body.indexOf("ADMISSIONS_FORBIDDEN: you do not have access")).toBeGreaterThan(guard);
    expect(guard).toBeLessThan(body.indexOf("from public.admission_offers"));
  });
});
