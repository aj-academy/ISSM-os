import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Files that intentionally keep a non-DD/MM/YY human label.
 * Machine YYYY-MM-DD keys use en-CA formatToParts and are not matched here.
 */
const ALLOWED: Record<string, string> = {
  "src/lib/admissions/dashboard-intelligence.ts": "Chart month buckets are period labels, not a single day.",
  "src/components/timetable/manager-workspace.tsx": "Calendar month headings stay as a month and year.",
  "src/lib/placement/reports-period.ts": "Month report titles stay as a month name. Day and week labels use DD/MM/YY.",
};

const BANNED =
  /toLocaleDateString\s*\(|toLocaleTimeString\s*\(|dateStyle\s*:|month\s*:\s*["'](?:short|long)["']/;

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (/\.tsx?$/.test(entry)) acc.push(full);
  }
  return acc;
}

describe("display date guard", () => {
  it("requires the shared formatter for human-readable absolute dates", () => {
    const source = readFileSync(path.resolve("src/lib/datetime/display-format.ts"), "utf8");
    expect(source).toContain("DD/MM/YY");
    expect(source).toContain("export function formatDisplayDate");
    expect(source).toContain("export function formatDisplayDateTime");
    expect(source).not.toMatch(/toLocaleDateString\s*\(/);
    const offenders: string[] = [];
    for (const file of walk(path.resolve("src"))) {
      const rel = path.relative(process.cwd(), file).replaceAll("\\", "/");
      if (rel === "src/lib/datetime/display-format.ts") continue;
      const text = readFileSync(file, "utf8");
      if (!BANNED.test(text)) continue;
      if (!ALLOWED[rel]) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it("documents the shared loader, upload transport, and connectivity root", () => {
    const agents = readFileSync(path.resolve("AGENTS.md"), "utf8");
    expect(agents).toContain("formatDisplayDate");
    expect(agents).toContain("DD/MM/YY");
    expect(agents).toContain("connectivity-monitor");
    expect(agents).toContain("upload-progress");
    expect(agents).toContain("IssmLoader");
    const button = readFileSync(path.resolve("src/components/ui/button.tsx"), "utf8");
    expect(button).toContain("loading");
    expect(button).toContain("IssmSpinner");
    const upload = readFileSync(path.resolve("src/lib/uploads/upload-progress.ts"), "utf8");
    expect(upload).not.toContain("setInterval");
  });
});
