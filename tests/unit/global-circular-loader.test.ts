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
    expect(loader).toContain("size-6 border-[3px]");
    expect(loader).toContain("text-[var(--issm-brand)]");
    expect(loader).toContain("motion-reduce:animate-none");
    expect(loader).toContain('aria-busy="true"');
    expect(loader).toContain('role="status"');
    expect(loader).not.toContain("issm-adm-skeleton");
    const leads = read("src/app/(protected)/admissions/leads/loading.tsx");
    expect(leads).toContain("AdmissionsLoadingState");
    expect(leads).toContain("Loading Lead Desk…");
    expect(read("src/components/admissions/ui/empty-state.tsx")).toContain('variant="section"');
  });

  it("has no active skeleton loading state in application source", () => {
    const root = path.resolve(process.cwd(), "src");
    const offenders: string[] = [];
    for (const file of walk(root)) {
      const src = readFileSync(file, "utf8");
      for (const token of FORBIDDEN) {
        if (src.includes(token)) offenders.push(`${path.relative(process.cwd(), file)}:${token}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the upload percentage bar and does not treat it as a skeleton", () => {
    const dock = read("src/components/ux/upload-progress-dock.tsx");
    expect(dock).toContain('role="progressbar"');
    expect(dock).toContain("aria-valuenow={task.percent}");
    expect(dock).not.toContain("issm-adm-skeleton");
  });
});
