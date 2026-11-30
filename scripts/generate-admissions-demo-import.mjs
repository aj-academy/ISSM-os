/**
 * Generate local-only Admissions bulk-import demo CSV files (no database writes).
 *
 * Usage:
 *   node scripts/generate-admissions-demo-import.mjs
 *   node scripts/generate-admissions-demo-import.mjs --rows=5000
 *
 * Writes under gitignored data/local-demo/. Splits into ≤2000-row files
 * (IMPORT_FILE_MAX_ROWS). Safe on any machine — does not touch Supabase.
 *
 * DO NOT import these files into Production. Use QA only.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "data", "local-demo");
const FILE_MAX_ROWS = 2000;
const DEFAULT_ROWS = 5000;

function parseRowsArg() {
  const arg = process.argv.find((a) => a.startsWith("--rows="));
  if (!arg) return DEFAULT_ROWS;
  const n = Number(arg.slice("--rows=".length));
  if (!Number.isFinite(n) || n < 1 || n > 50_000) {
    throw new Error("--rows must be between 1 and 50000");
  }
  return Math.floor(n);
}

function csvEscape(value) {
  const s = String(value ?? "");
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function _buildRows(total) {
  const header = [
    "Student Name",
    "Mobile Number",
    "Email",
    "Lead Source",
    "Enquiry Summary",
  ];
  const lines = [header.map(csvEscape).join(",")];
  const stamp = Date.now().toString(36);
  for (let i = 1; i <= total; i += 1) {
    // Synthetic 12-digit mobiles unique within this export (not real numbers).
    const mobile = `91${String(6000000000 + i).slice(0, 10)}`;
    const name = `DEMO PERF ${stamp} ${String(i).padStart(5, "0")}`;
    const email = `demo.perf.${stamp}.${i}@issm.test`;
    const source = i % 5 === 0 ? "WEBSITE" : "MANUAL_IMPORT";
    const summary = `Local demo row ${i} — performance import dataset (not production).`;
    lines.push([name, mobile, email, source, summary].map(csvEscape).join(","));
  }
  return lines.join("\n") + "\n";
}

function splitFiles(total) {
  const parts = [];
  let remaining = total;
  let part = 1;
  while (remaining > 0) {
    const size = Math.min(FILE_MAX_ROWS, remaining);
    parts.push({ part, size });
    remaining -= size;
    part += 1;
  }
  return parts;
}

function main() {
  const total = parseRowsArg();
  mkdirSync(OUT_DIR, { recursive: true });
  const parts = splitFiles(total);
  const written = [];
  let offset = 0;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");

  for (const { part, size } of parts) {
    // Rebuild only the slice by generating full set once would be memory-heavy for 50k;
    // generate contiguous segments via temporary offset in filenames only.
    const header = [
      "Student Name",
      "Mobile Number",
      "Email",
      "Lead Source",
      "Enquiry Summary",
    ];
    const lines = [header.map(csvEscape).join(",")];
    const runId = stamp.slice(0, 19);
    for (let i = 1; i <= size; i += 1) {
      const n = offset + i;
      const mobile = `91${String(6000000000 + n).slice(0, 10)}`;
      const name = `DEMO PERF ${runId} ${String(n).padStart(5, "0")}`;
      const email = `demo.perf.${runId.replace(/-/g, "")}.${n}@issm.test`;
      const source = n % 5 === 0 ? "WEBSITE" : "MANUAL_IMPORT";
      const summary = `Local demo row ${n} — performance import dataset (not production).`;
      lines.push([name, mobile, email, source, summary].map(csvEscape).join(","));
    }
    offset += size;
    const fileName = `admissions-demo-leads-${total}-part${part}-of-${parts.length}.csv`;
    const filePath = path.join(OUT_DIR, fileName);
    writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
    written.push({ fileName, rows: size });
  }

  // Manifest for operators (no secrets).
  writeFileSync(
    path.join(OUT_DIR, "README-DEMO.txt"),
    [
      "ISSM local-only Admissions demo import files",
      `generated_at=${new Date().toISOString()}`,
      `total_rows=${total}`,
      `files=${written.length}`,
      "",
      "SAFETY",
      "- These CSVs are for local/QA bulk-import performance checks only.",
      "- DO NOT import into Production Supabase (ulfpefapjpglqrqbmgxp).",
      "- Prefer npm run dev:qa with QA project wfjfqrhrvfxhtehipnwv.",
      "- College import UI caps each file at 2000 rows — use the part files.",
      "",
      "Files:",
      ...written.map((w) => `- ${w.fileName} (${w.rows} rows)`),
      "",
    ].join("\n"),
    "utf8",
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        outDir: "data/local-demo",
        totalRows: total,
        files: written,
        warning: "Do not import into Production. Use QA only.",
      },
      null,
      2,
    ),
  );
}

main();
