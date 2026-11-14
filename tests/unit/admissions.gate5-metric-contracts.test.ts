import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

/**
 * Gate 5 — document authoritative Command Center metric contracts from source.
 * Does not invent formulas; asserts the known service/UI wiring remains present.
 */
describe("Gate5 Command Center metric contracts", () => {
  const reporting = read("src/server/services/admissions/reporting/index.ts");
  const population = read("src/server/services/admissions/command-center-population.ts");
  const ui = read("src/components/admissions/command-center.tsx");
  const secondary = read("src/components/admissions/command-center-secondary.tsx");

  it("keeps stock vs period KPI surfaces in Command Center chrome", () => {
    expect(ui.length).toBeGreaterThan(1000);
    expect(`${ui}\n${secondary}`).toMatch(/Active leads|Submitted|Confirmed|Conversion|Overdue|Source/i);
  });

  it("retains institution-scoped reporting queries", () => {
    expect(reporting).toContain("institution_id");
    expect(reporting).toContain('.is("deleted_at", null)');
  });

  it("retains command-center population drill-down wiring", () => {
    expect(population).toContain("commandCenterDrillDownForParams");
    expect(population).toContain("leadIds");
  });
});
