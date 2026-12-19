import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === ".tmp-qa-run") continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.(tsx|css)$/.test(name)) out.push(full);
  }
  return out;
}

const FORBIDDEN = [
  "issm-adm-skeleton",
  "issm-adm-skeleton-soft",
  "issm-adm-skeleton-pulse",
  "animate-pulse",
  "issm-adm-spin",
];

describe("global circular loader", () => {
  it("keeps the Lead Desk ring as the only loading mark", () => {
    const loader = read("src/components/ux/issm-loader.tsx");
    expect(loader).toContain("outer: 46");
    expect(loader).toContain('const LOADER_RED = "#d91d52"');
    expect(loader).toContain('const LOADER_TRACK = "#f6c9d6"');
    expect(loader).toContain("issm-loader-arc-inner");
    expect(loader).toContain("min-h-[calc(100dvh-6.75rem)]");
    expect(loader).not.toContain("rounded-lg border");
    expect(loader).toContain('aria-busy="true"');
    expect(loader).toContain('role="status"');
    expect(loader).not.toContain("issm-adm-skeleton");
    const css = read("src/app/globals.css");
    expect(css).toContain("--issm-loader-red: #d91d52");
    expect(css).toContain("--issm-loader-track: #f6c9d6");
    expect(css).toContain("issm-loader-spin 0.8s linear infinite");
    const leads = read("src/app/(protected)/admissions/leads/loading.tsx");
    expect(leads).toContain("AdmissionsRoutePending");
    expect(leads).toContain("Opening Lead Desk");
    expect(read("src/components/admissions/ui/empty-state.tsx")).toContain('variant="section"');
  });

  it("has no active skeleton loading state in application source", () => {
    const root = path.resolve(process.cwd(), "src");
    const offenders: string[] = [];
    for (const file of walk(root)) {
      const rel = path.relative(process.cwd(), file);
      // CSS custom-property names and keyframe identifiers may retain legacy tokens.
      if (rel.replace(/\\/g, "/").endsWith("app/globals.css")) continue;
      const src = readFileSync(file, "utf8");
      for (const token of FORBIDDEN) {
        if (src.includes(token)) offenders.push(`${rel}:${token}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the upload percentage bar and does not treat it as a skeleton", () => {
    const dock = read("src/components/ux/upload-progress-dock.tsx");
    expect(dock).toContain('role="progressbar"');
    expect(dock).toContain("aria-valuenow={percent ?? undefined}"); expect(dock).toContain("aria-valuemin={0}"); expect(dock).toContain("aria-valuemax={100}"); expect(dock).toContain("task.percent");
    expect(dock).not.toContain("issm-adm-skeleton");
  });
});
