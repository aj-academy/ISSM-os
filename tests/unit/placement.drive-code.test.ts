import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20261005120000_placement_drive_code_allocator.sql";
const migration = read(migrationPath);
const service = read("src/server/services/placement/drives.ts");
const form = read("src/components/placement/drive-form.tsx");
const modal = read("src/components/placement/placement-modal.tsx");
const original = read("supabase/migrations/20260916120000_placements_drives.sql");

describe("placement drive code allocator", () => {
  it("uses one new migration version", () => {
    const versions = readdirSync(path.resolve(process.cwd(), "supabase/migrations"))
      .filter((name) => /^\d{14}_.+\.sql$/.test(name))
      .map((name) => name.slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.filter((version) => version === "20261005120000")).toHaveLength(1);
  });

  it("allocates DRV-NNNN per institution from a locked counter", () => {
    expect(migration).toContain("create table public.placement_drive_code_counters");
    expect(migration).toContain("on conflict (institution_id) do update");
    expect(migration).toContain("where d.institution_id = p_institution_id");
    expect(migration).toContain("'DRV-' || lpad(allocated::text, 4, '0')");
    expect(migration).toContain("DRV-0001 then DRV-0002");
    expect(migration).toContain("^drv-([0-9]+)$");
    expect(migration).not.toMatch(/count\(\*\)/i);
    expect(migration).not.toMatch(/lock table public\.institutions/i);
  });

  it("skips a generated code that already exists and never rewrites stored codes", () => {
    expect(migration).toContain("exit when not exists");
    expect(migration).toContain("allocated := allocated + 1");
    expect(migration).toContain("lower(btrim(d.drive_code)) = lower(candidate)");
    expect(migration).not.toMatch(/update\s+public\.placement_drives/i);
    expect(migration).toContain("Existing non-DRV codes are ignored and never rewritten");
    expect(migration).toContain("before insert on public.placement_drives");
    expect(migration).not.toMatch(/before update on public\.placement_drives/i);
    expect(migration).toContain("length(btrim(NEW.drive_code)) > 0");
    expect(migration).toContain("return NEW");
  });

  it("keeps the existing per-institution unique constraint", () => {
    expect(original).toContain("placement_drives_institution_code_uidx");
    expect(original).toContain("lower(btrim(drive_code))");
    expect(migration).not.toMatch(/drop index[\s\S]*placement_drives_institution_code_uidx/i);
  });

  it("does not take a drive code from the create or edit form", () => {
    expect(form).not.toContain('name="driveCode"');
    expect(form).not.toContain('label="Drive code"');
    expect(form).toContain('<div className="sm:col-span-2">');
    expect(form).toContain('variant === "full"');
    expect(form).toContain("defaults?.driveCode");
    const requirementFields = form.slice(
      form.indexOf('<div className="sm:col-span-2">'),
      form.indexOf('{variant === "schedule"'),
    );
    expect(requirementFields).not.toContain("Drive code");
    expect(requirementFields).toContain('name="title"');
    expect(requirementFields).toContain('name="jobRole"');
  });

  it("leaves drive_code out of the write payload and retries a unique collision", () => {
    expect(service).not.toContain("drive_code: data.driveCode");
    expect(service).toContain('error?.code === "23505"');
    expect(service).toContain("attempt < 5");
    expect(service).toContain('.select("id, drive_code, title, company_id, status, job_role, registration_deadline, drive_start_at")');
  });

  it("keeps the modal scrollbar hidden while the dialog can still scroll", () => {
    expect(modal).toContain("overflow-y-auto scrollbar-hidden");
    expect(modal).toContain("overflow-x-hidden");
    expect(modal).toContain("lg:h-[94dvh]");
    expect(modal).toContain("lg:w-[96vw]");
  });
});
