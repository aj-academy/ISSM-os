import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("track C mobile operations contract", () => {
  it("keeps vendor destinations in a wrapping nav with a 44px target", () => {
    const shell = read("src/components/vendor-portal/vendor-shell.tsx");
    expect(shell).toContain("flex-wrap");
    expect(shell).toContain("min-h-11");
    expect(shell).toContain('aria-label="Vendor"');
    expect(shell).not.toContain("overflow-x-auto");
    expect(shell).not.toContain("fixed inset-0");
  });

  it("contains admissions tables and offers a card slot below 1025px", () => {
    const table = read("src/components/admissions/ui/section-card.tsx");
    expect(table).toContain("min-w-0 max-w-full overflow-x-auto");
    expect(table).toContain("min-[1025px]:hidden");
    expect(table).toContain("hidden min-[1025px]:block");
    expect(table).toContain("max-[1024px]:[contain:inline-size]");
  });

  it("shows counselling, applications, interviews, confirmed, and assessment center records as cards on small screens", () => {
    for (const file of [
      "src/components/admissions/counselling-workspace.tsx",
      "src/components/admissions/applications-workspace.tsx",
      "src/components/admissions/interviews-workspace.tsx",
      "src/components/admissions/confirmed-admissions-workspace.tsx",
      "src/components/admissions/assessment-center-workspace.tsx",
      "src/components/admissions/operational-queue-workspace.tsx",
    ]) {
      const src = read(file);
      // Shared IssmDataTable chrome (responsive table / mobile).
      expect(src, file).toContain("IssmDataTable");
    }
  });

  it("keeps the placement drive card list below 1025px and scrolls the shared table", () => {
    const drives = read("src/components/placement/drive-workspace.tsx");
    expect(drives).toContain("min-[1025px]:hidden");
    expect(drives).toContain("IssmDataTable");
    expect(drives).toContain("issm-placements-directory");
    expect(drives).not.toContain("hidden min-w-0 min-[1025px]:block");
    const table = read("src/components/placement/placement-table.tsx");
    // Bounded table-owned scroll (desktop + mobile): no page-owned overflow-visible.
    expect(table).toContain("overflow-x-auto");
    expect(table).toContain("overflow-y-auto");
    expect(table).not.toContain("overflow-y-visible");
    expect(table).not.toContain("min-[1025px]:overflow-visible");
    expect(table).toContain('data-issm-table-scroll="placement"');
  });

  it("keeps super-admin users DataTable and audit mobile card split", () => {
    const users = read("src/components/super-admin/users-workspace.tsx");
    const audit = read("src/components/super-admin/audit-workspace.tsx");
    expect(users).toContain("IssmDataTable");
    expect(users).toContain("Deactivate user");
    expect(audit).toContain("min-[1025px]:block");
    expect(audit).toContain("min-[1025px]:hidden");
  });
});

