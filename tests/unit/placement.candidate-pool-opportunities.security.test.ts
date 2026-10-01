import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const poolPath = "supabase/migrations/20260930205115_placement_candidate_pool.sql";
const opportunitiesPath =
  "supabase/migrations/20261001060121_placement_student_opportunities.sql";

describe("placement recovered RPC security", () => {
  it("pins search_path and uses SECURITY DEFINER for candidate pool", () => {
    const migration = read(poolPath);
    expect(migration).toMatch(/security\s+definer/i);
    expect(migration).toMatch(/set\s+search_path\s*=\s*public/i);
    expect(migration).toContain("is_placement_operator()");
    expect(migration).toContain("current_app_user_institution_id()");
    expect(migration).toContain("d.institution_id = v_inst");
  });

  it("denies unauthorized callers by returning empty for candidate pool", () => {
    const migration = read(poolPath);
    expect(migration).toContain("auth.uid() is null");
    expect(migration).toContain("return '[]'::jsonb");
    expect(migration).not.toMatch(/grant execute[\s\S]*to anon/i);
    expect(migration).toMatch(/revoke all[\s\S]*from public, anon/i);
  });

  it("pins search_path and scopes student opportunities to own active student", () => {
    const migration = read(opportunitiesPath);
    expect(migration).toMatch(/security\s+definer/i);
    expect(migration).toMatch(/set\s+search_path\s*=\s*public/i);
    expect(migration).toContain("is_student()");
    expect(migration).toContain("sp.user_id = auth.uid()");
    expect(migration).toContain("sp.institution_id = v_inst");
    expect(migration).toContain("d.institution_id = v_inst");
  });

  it("does not require service_role and does not grant public/anon execute", () => {
    const pool = read(poolPath);
    const opportunities = read(opportunitiesPath);
    for (const migration of [pool, opportunities]) {
      expect(migration).not.toMatch(/service_role/i);
      expect(migration).not.toMatch(/grant execute[\s\S]*to public/i);
      expect(migration).not.toMatch(/grant execute[\s\S]*to anon/i);
      expect(migration).toMatch(/grant execute[\s\S]*to authenticated/i);
    }
  });

  it("contains no dynamic SQL", () => {
    const pool = read(poolPath);
    const opportunities = read(opportunitiesPath);
    for (const migration of [pool, opportunities]) {
      expect(migration).not.toMatch(/\bexecute\s+'/i);
      expect(migration).not.toMatch(/\bexecute\s+"/i);
      expect(migration).not.toMatch(/\bformat\s*\(/i);
    }
  });
});
