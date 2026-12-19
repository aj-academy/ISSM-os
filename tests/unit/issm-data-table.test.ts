import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  compareIssmDataTableTextThenId,
  filterAndSortIssmDataTableRows,
  initializeIssmDataTable,
  ISSM_DATA_TABLE_PAGE_SIZES,
  paginateIssmDataTableRows,
  toggleIssmDataTableSort,
  type IssmDataTableColumn,
} from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

type Row = { id: string; name: string; email: string };

const columns: IssmDataTableColumn<Row>[] = [
  { key: "name", label: "Name", getValue: (row) => row.name },
  { key: "email", label: "Email", getValue: (row) => row.email },
];

const rows: Row[] = Array.from({ length: 55 }, (_, index) => ({
  id: String(index + 1),
  name: `User ${String(index + 1).padStart(2, "0")}`,
  email: `user${index + 1}@issm.test`,
}));

const getRowKey = (row: Row) => row.id;

describe("IssmDataTable helpers", () => {
  it("registers Admissions-aligned page sizes (10/20/25/50/100/200, default 25)", () => {
    const config = initializeIssmDataTable("users-access-table");
    expect(config.tableId).toBe("users-access-table");
    expect(config.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect([...ISSM_DATA_TABLE_PAGE_SIZES]).toEqual([10, 20, 25, 50, 100, 200]);
    expect(config.pageSizeOptions).toEqual(ISSM_DATA_TABLE_PAGE_SIZES);
    expect(MAX_PAGE_SIZE).toBe(200);
    expect(Math.max(...ISSM_DATA_TABLE_PAGE_SIZES)).toBeLessThanOrEqual(MAX_PAGE_SIZE);
  });

  it("filters and sorts the full dataset before windowing", () => {
    const filtered = filterAndSortIssmDataTableRows(rows, columns, "user 03", null, getRowKey);
    expect(filtered.map((row) => row.id)).toEqual(["3"]);

    const sorted = filterAndSortIssmDataTableRows(
      rows.slice(0, 3),
      columns,
      "",
      { key: "name", direction: "desc" },
      getRowKey,
    );
    expect(sorted.map((row) => row.name)).toEqual(["User 03", "User 02", "User 01"]);
  });

  it("uses numeric-aware order and a unique id tie-break", () => {
    expect(compareIssmDataTableTextThenId("User 2", "User 10", "b", "a")).toBeLessThan(0);
    expect(compareIssmDataTableTextThenId("", "Alpha", "z", "a")).toBeLessThan(0);
    expect(compareIssmDataTableTextThenId("", "Alpha", "z", "a", "desc")).toBeGreaterThan(0);

    const tied: Row[] = [
      { id: "b", name: "Same", email: "b@issm.test" },
      { id: "a", name: "Same", email: "a@issm.test" },
      { id: "c", name: "User 10", email: "c@issm.test" },
      { id: "d", name: "User 2", email: "d@issm.test" },
    ];
    const sorted = filterAndSortIssmDataTableRows(
      tied,
      columns,
      "",
      { key: "name", direction: "asc" },
      getRowKey,
    );
    expect(sorted.map((row) => row.id)).toEqual(["a", "b", "d", "c"]);

    const pageOne = paginateIssmDataTableRows(sorted, 1, 2);
    const pageTwo = paginateIssmDataTableRows(sorted, 2, 2);
    expect(pageOne.items.map((row) => row.id)).toEqual(["a", "b"]);
    expect(pageTwo.items.map((row) => row.id)).toEqual(["d", "c"]);
    expect(pageOne.items.some((row) => pageTwo.items.some((other) => other.id === row.id))).toBe(
      false,
    );
  });

  it("windows exactly pageSize rows and keeps a short final page", () => {
    const first = paginateIssmDataTableRows(rows, 1, 10);
    expect(first.items).toHaveLength(10);
    expect(first.from).toBe(1);
    expect(first.to).toBe(10);
    expect(first.total).toBe(55);
    expect(first.totalPages).toBe(6);

    const last = paginateIssmDataTableRows(rows, 6, 10);
    expect(last.items).toHaveLength(5);
    expect(last.from).toBe(51);
    expect(last.to).toBe(55);

    const twenty = paginateIssmDataTableRows(rows, 1, 20);
    expect(twenty.items).toHaveLength(20);

    const fifty = paginateIssmDataTableRows(rows, 2, 50);
    expect(fifty.items).toHaveLength(5);
    expect(fifty.page).toBe(2);
  });

  it("toggles sort state", () => {
    expect(toggleIssmDataTableSort(null, "name")).toEqual({ key: "name", direction: "asc" });
    expect(toggleIssmDataTableSort({ key: "name", direction: "asc" }, "name")).toEqual({
      key: "name",
      direction: "desc",
    });
    expect(toggleIssmDataTableSort({ key: "name", direction: "desc" }, "name")).toBeNull();
  });
});

describe("IssmDataTable UI contracts", () => {
  it("resets scroll on page change and keeps footer outside the scrollport", () => {
    const ui = read("src/components/datatable/issm-data-table.tsx");
    expect(ui).toContain("scrollRef");
    expect(ui).toContain("el.scrollTop = 0");
    expect(ui).toContain('closest(".issm-users-directory")');
    expect(ui).toContain("content.scrollTop = 0");
    expect(ui).toContain("data-page-row-count");
    expect(ui).toContain("issm-datatable__footer");
    expect(ui.indexOf("issm-datatable__scroll")).toBeLessThan(ui.indexOf("issm-datatable__footer"));
    expect(ui).toContain("DEFAULT_PAGE_SIZE");
  });

  it("users workspace wires IssmDataTable with Admissions default page size", () => {
    const page = read("src/app/(protected)/super-admin/users/page.tsx");
    const workspace = read("src/components/super-admin/users-workspace.tsx");
    expect(page).toContain("guardGlobalSuperAdminRoute");
    expect(page).toContain("listOperationalPlatformUsers");
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain("defaultPageSize={DEFAULT_PAGE_SIZE}");
    expect(workspace).not.toContain("createServiceRoleClient");
  });

  it("bounds vertical scroll and sticky headers remain for datatable scrollport", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.issm-datatable__scroll\s*\{[\s\S]*?overflow:\s*auto/);
    expect(css).toMatch(/\.issm-datatable__table thead th\s*\{[\s\S]*?position:\s*sticky/);
  });
});
