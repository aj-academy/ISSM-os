import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement reports Step 1 boundaries", () => {
  it("creates no reporting migrations, RPCs, views, materialized views, or indexes", () => {
    const migrationDir = path.resolve(process.cwd(), "supabase/migrations");
    const files = readdirSync(migrationDir);
    const reportMigrations = files.filter((name) =>
      /report|analytics|phase.?12|dashboard.?metric/i.test(name),
    );
    expect(reportMigrations).toEqual([]);

    const service = read("src/server/services/placement/reports.ts");
    expect(service).not.toContain("create or replace function");
    expect(service).not.toContain("create view");
    expect(service).not.toContain("materialized");
    expect(service).not.toContain("create index");
    expect(service).not.toContain('rpc("');
  });

  it("does not introduce a global placed flag or placementRate helper", () => {
    const aggregate = read("src/lib/placement/reports-aggregate.ts");
    const types = read("src/lib/placement/reports-types.ts");
    const query = read("src/lib/placement/reports-query.ts");
    for (const source of [aggregate, types, query]) {
      expect(source).not.toContain("is_placed");
      expect(source).not.toContain("placement_status");
      expect(source).not.toContain("placementRate");
    }
  });

  it("does not create reports UI route or sidebar entry", () => {
    const appDir = path.resolve(process.cwd(), "src/app/(protected)/placements");
    const entries = readdirSync(appDir, { withFileTypes: true }).map((e) => e.name);
    expect(entries).not.toContain("reports");
    expect(read("src/lib/navigation/module-links.ts")).not.toMatch(/Reports/);
  });
});
