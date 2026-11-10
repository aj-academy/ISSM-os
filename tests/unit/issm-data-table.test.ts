import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  filterAndSortIssmDataTableRows,
  initializeIssmDataTable,
  paginateIssmDataTableRows,
  toggleIssmDataTableSort,
  type IssmDataTableColumn,
} from "@/lib/datatable/initialize-datatable";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

type Row = { id: string; name: string; email: string };

const columns: IssmDataTableColumn<Row>[] = [
  { key: "name", label: "Name", getValue: (row) => row.name },
  { key: "email", label: "Email", getValue: (row) => row.email },
];

const rows: Row[] = [
  { id: "1", name: "Ada Admin", email: "ada@issm.test" },
  { id: "2", name: "Ben Staff", email: "ben@issm.test" },
  { id: "3", name: "Cara Faculty", email: "cara@issm.test" },
];

describe("IssmDataTable helpers", () => {
  it("registers defaults for a table id", () => {
    const config = initializeIssmDataTable("users-access-table", { pageSize: 100 });
    expect(config.tableId).toBe("users-access-table");
    expect(config.pageSize).toBe(100);
    expect(config.pageSizeOptions).toContain(10);
    expect(config.pageSizeOptions).toContain(500);
  });

  it("filters and sorts without mutating authorization datasets", () => {
    const filtered = filterAndSortIssmDataTableRows(rows, columns, "cara", null);
    expect(filtered.map((row) => row.id)).toEqual(["3"]);

    const sorted = filterAndSortIssmDataTableRows(rows, columns, "", {
      key: "name",
      direction: "desc",
    });
    expect(sorted.map((row) => row.name)).toEqual([
      "Cara Faculty",
      "Ben Staff",
      "Ada Admin",
    ]);
  });

  it("paginates and toggles sort state", () => {
    const page = paginateIssmDataTableRows(rows, 2, 2);
    expect(page.page).toBe(2);
    expect(page.items).toHaveLength(1);
    expect(page.from).toBe(3);
    expect(page.to).toBe(3);

    expect(toggleIssmDataTableSort(null, "name")).toEqual({ key: "name", direction: "asc" });
    expect(toggleIssmDataTableSort({ key: "name", direction: "asc" }, "name")).toEqual({
      key: "name",
      direction: "desc",
    });
    expect(toggleIssmDataTableSort({ key: "name", direction: "desc" }, "name")).toBeNull();
  });
});

describe("IssmDataTable UI contracts", () => {
  it("bounds vertical scroll like PR #311 and keeps sticky headers", () => {
    const css = read("src/app/globals.css");
    const scroll = css.slice(css.indexOf(".issm-datatable__scroll {"));
    expect(scroll).toContain("overflow: auto");
    expect(scroll).toContain("max-height: min(70vh, calc(100dvh - 16rem))");
    expect(scroll).toContain("min-width: 0");
    expect(css).toMatch(/\.issm-datatable\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(
      /\.issm-datatable__table thead th\s*\{[\s\S]*?position:\s*sticky/,
    );
    // Shared table wrap from PR #311 remains intact.
    expect(css).toMatch(/\.issm-table-wrap\s*\{[\s\S]*?max-height:\s*min\(70vh/);
  });

  it("users page keeps server-side GSA guard and operational listing", () => {
    const page = read("src/app/(protected)/super-admin/users/page.tsx");
    const workspace = read("src/components/super-admin/users-workspace.tsx");
    expect(page).toContain("guardGlobalSuperAdminRoute");
    expect(page).toContain("listOperationalPlatformUsers");
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).not.toContain("createServiceRoleClient");
  });
});
