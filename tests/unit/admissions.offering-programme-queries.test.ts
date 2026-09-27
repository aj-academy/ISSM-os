import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  OFFERING_PROGRAMME_SELECT,
  offeringProgrammeLabel,
} from "@/server/services/admissions/offering-programme";

const root = process.cwd();
const migrationsDir = path.join(root, "supabase/migrations");

function read(file: string) {
  return readFileSync(path.resolve(root, file), "utf8").replace(/\r\n/g, "\n");
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(entry) ? [full] : [];
  });
}

const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => read(path.join("supabase/migrations", f)));

function balanced(text: string, openIndex: number): string {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(openIndex + 1, i);
    }
  }
  throw new Error("unbalanced parentheses");
}

function topLevelFields(list: string): string[] {
  const fields: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) fields.push(current.trim());
  return fields;
}

function createTableBody(table: string): string {
  for (const sql of migrations) {
    const match = new RegExp(`create table (?:if not exists )?public\\.${table}\\s*\\(`, "i").exec(sql);
    if (match) return balanced(sql, match.index + match[0].length - 1);
  }
  throw new Error(`table ${table} not found`);
}

function offeringColumns(): Set<string> {
  const columns = new Set<string>();
  for (const field of topLevelFields(createTableBody("admission_program_offerings"))) {
    const name = field.split(/\s+/)[0].toLowerCase();
    if (!["constraint", "primary", "unique", "foreign", "check"].includes(name)) columns.add(name);
  }
  for (const sql of migrations) {
    for (const alter of sql.matchAll(/alter table public\.admission_program_offerings\b([\s\S]*?);/gi)) {
      for (const add of alter[1].matchAll(/add column (?:if not exists )?(\w+)/gi)) columns.add(add[1]);
    }
  }
  return columns;
}

const serviceFiles = walk(path.join(root, "src"));

describe("offeringProgrammeLabel", () => {
  it("maps programmes.code and programmes.name from an object embed", () => {
    expect(offeringProgrammeLabel({ programmes: { code: "BSC-CS", name: "B.Sc Computer Science" } })).toEqual({
      code: "BSC-CS",
      name: "B.Sc Computer Science",
    });
  });

  it("maps array-shaped embeds from PostgREST", () => {
    expect(
      offeringProgrammeLabel([{ programmes: [{ code: "MBA", name: "Master of Business Administration" }] }]),
    ).toEqual({ code: "MBA", name: "Master of Business Administration" });
  });

  it("returns nulls when the offering or programme is not visible", () => {
    expect(offeringProgrammeLabel(null)).toEqual({ code: null, name: null });
    expect(offeringProgrammeLabel(undefined)).toEqual({ code: null, name: null });
    expect(offeringProgrammeLabel({ programmes: null })).toEqual({ code: null, name: null });
    expect(offeringProgrammeLabel([])).toEqual({ code: null, name: null });
  });

  it("selects the programme label through the offering relationship", () => {
    expect(OFFERING_PROGRAMME_SELECT).toBe("programmes ( code, name )");
  });
});

describe("admission_program_offerings query shape", () => {
  const columns = offeringColumns();

  it("the canonical offering table has programme_id and no name column", () => {
    expect(columns.has("programme_id")).toBe(true);
    expect(columns.has("name")).toBe(false);
  });

  it("no embedded offering select requests a column the table does not have", () => {
    let embeds = 0;
    for (const file of serviceFiles) {
      const source = read(file);
      for (const match of source.matchAll(/admission_program_offerings((?:![a-z_]+)*)\s*\(/g)) {
        embeds += 1;
        const body = balanced(source, match.index + match[0].length - 1);
        for (const field of topLevelFields(body)) {
          if (field.includes("(") || field.startsWith("${") || field === "*") continue;
          expect(columns.has(field), `${path.relative(root, file)}: offering.${field}`).toBe(true);
        }
      }
    }
    expect(embeds).toBeGreaterThan(0);
  });

  it("no direct offering select requests a column the table does not have", () => {
    for (const file of serviceFiles) {
      const source = read(file);
      const direct = /\.from\("admission_program_offerings"\)\s*\.select\(\s*(["`])([\s\S]*?)\1/g;
      for (const match of source.matchAll(direct)) {
        for (const field of topLevelFields(match[2])) {
          if (field.includes("(") || field.startsWith("${") || field === "*") continue;
          expect(columns.has(field), `${path.relative(root, file)}: offering.${field}`).toBe(true);
        }
      }
    }
  });
});

describe("offer and confirmation embeds name a real foreign key", () => {
  const files = [
    "src/server/services/admissions/offers.ts",
    "src/server/services/admissions/admission-confirmations.ts",
  ];
  const doubleLinked = [
    "admission_applications",
    "admission_applicants",
    "admission_program_offerings",
    "admission_intakes",
    "admission_cycles",
    "admission_student_handovers",
  ];

  it.each(files)("%s hints every embed that has both a column FK and an institution FK", (file) => {
    const source = read(file);
    for (const table of doubleLinked) {
      expect(source, `${file}: ${table} embed without FK hint`).not.toMatch(
        new RegExp(`\\b${table}(?:!inner)?\\s*\\(`),
      );
    }
  });

  it.each(files)("%s only uses FK hints that exist as inline column references", (file) => {
    const source = read(file);
    const hints = [...source.matchAll(/\b(\w+)!(\w+_fkey)\b/g)];
    expect(hints.length).toBeGreaterThan(0);
    for (const [, target, hint] of hints) {
      const constraintBase = hint.slice(0, -"_fkey".length);
      const found = migrations.some((sql) =>
        [...sql.matchAll(/create table (?:if not exists )?public\.(\w+)\s*\(/gi)].some((create) => {
          const table = create[1];
          if (!constraintBase.startsWith(`${table}_`)) return false;
          const column = constraintBase.slice(table.length + 1);
          const body = balanced(sql, create.index + create[0].length - 1);
          const reference = new RegExp(
            `\\b${column}\\s+uuid(?:\\s+not null)?\\s+references public\\.(\\w+) \\(id\\)`,
          ).exec(body);
          return Boolean(reference) && (reference?.[1] === target || table === target);
        }),
      );
      expect(found, `${file}: ${target}!${hint}`).toBe(true);
    }
  });
});
