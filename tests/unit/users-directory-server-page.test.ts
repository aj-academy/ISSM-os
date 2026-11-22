import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { operationalPageBounds, pageOperationalRows } from "@/lib/super-admin/operational-campus";
import {
  applyUsersDirectoryQueryToSearchParams,
  canonicalUsersDirectoryQuery,
  compareUsersDirectoryRows,
  parseUsersDirectoryQuery,
  selectUsersDirectoryPage,
  usersDirectoryOrderColumns,
  usersDirectorySortKey,
  USERS_DIRECTORY_PAGE_SIZES,
  USERS_DIRECTORY_SEARCH_COLUMNS,
  type UsersDirectoryFixtureRow,
} from "@/lib/super-admin/users-directory-page";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function row(
  id: string,
  patch: Partial<UsersDirectoryFixtureRow> = {},
): UsersDirectoryFixtureRow {
  return {
    id,
    full_name: `User ${id}`,
    email: `${id}@issm.test`,
    phone: null,
    status: "ACTIVE",
    institution_id: "inst-a",
    module_access: ["ACADEMICS"],
    platform_roles: [],
    admissions_roles: [],
    module_roles: [],
    ...patch,
  };
}

function directory(count: number): UsersDirectoryFixtureRow[] {
  return Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    const status = n % 10 === 0 ? "INACTIVE" : n % 17 === 0 ? "SUSPENDED" : "ACTIVE";
    return row(`user-${String(n).padStart(3, "0")}`, {
      full_name: `User ${String(n).padStart(2, "0")}`,
      email: `user${n}@issm.test`,
      phone: n % 2 === 0 ? `555${n}` : null,
      status,
      module_access: n % 3 === 0 ? ["ADMISSIONS"] : ["ACADEMICS"],
      platform_roles: n % 4 === 0 ? ["FACULTY"] : [],
      admissions_roles: n % 3 === 0 ? ["COUNSELLOR"] : [],
      module_roles: n % 6 === 0 ? [{ module: "ACADEMICS", role: "MODULE_ADMIN" }] : [],
    });
  });
}

describe("Users directory server page", () => {
  const rows = directory(55);

  it("returns the first page at the default size", () => {
    const page = selectUsersDirectoryPage(rows, { page: 1, pageSize: 25, institutionId: "inst-a" });
    expect(page.meta).toMatchObject({ total: 55, page: 1, pageSize: 25, from: 1, to: 25, totalPages: 3 });
    expect(page.items).toHaveLength(25);
    expect(page.items[0]?.id).toBe("user-001");
    expect(page.items[24]?.id).toBe("user-025");
  });

  it("returns a middle page", () => {
    const page = selectUsersDirectoryPage(rows, { page: 2, pageSize: 20, institutionId: "inst-a" });
    expect(page.meta).toMatchObject({ total: 55, page: 2, from: 21, to: 40 });
    expect(page.items.map((item) => item.id)).toEqual(
      Array.from({ length: 20 }, (_, index) => `user-${String(index + 21).padStart(3, "0")}`),
    );
  });

  it("returns a short last page and clamps a page past the end", () => {
    const last = selectUsersDirectoryPage(rows, { page: 3, pageSize: 20, institutionId: "inst-a" });
    expect(last.items).toHaveLength(15);
    expect(last.meta).toMatchObject({ page: 3, from: 41, to: 55, total: 55, totalPages: 3 });
    expect(last.items.at(-1)?.id).toBe("user-055");

    const clamped = selectUsersDirectoryPage(rows, { page: 99, pageSize: 20, institutionId: "inst-a" });
    expect(clamped.meta.page).toBe(3);
    expect(clamped.items).toHaveLength(15);
  });

  it("returns an empty window without inventing rows", () => {
    const page = selectUsersDirectoryPage(rows, {
      search: "zzz-no-match-issm-qa",
      page: 4,
      pageSize: 25,
      institutionId: "inst-a",
    });
    expect(page.items).toEqual([]);
    expect(page.meta).toMatchObject({ total: 0, page: 1, from: 0, to: 0, totalPages: 1 });
  });

  it("searches name, email, phone, and status before paging", () => {
    expect(
      selectUsersDirectoryPage(rows, { search: "user12@issm.test", institutionId: "inst-a" }).items.map(
        (item) => item.id,
      ),
    ).toEqual(["user-012"]);
    expect(
      selectUsersDirectoryPage(rows, { search: "55512", institutionId: "inst-a" }).items.map((item) => item.id),
    ).toEqual(["user-012"]);
    const inactive = selectUsersDirectoryPage(rows, { search: "inactive", institutionId: "inst-a" });
    expect(inactive.meta.total).toBeGreaterThan(0);
    expect(inactive.items.every((item) => item.status === "INACTIVE")).toBe(true);
    expect(USERS_DIRECTORY_SEARCH_COLUMNS).toEqual(["full_name", "email", "phone", "status"]);
  });

  it("sorts with a unique id tie-breaker that does not flip when the direction flips", () => {
    const tied = [
      row("b", { full_name: "Sam", email: "b@issm.test" }),
      row("a", { full_name: "Sam", email: "a@issm.test" }),
      row("c", { full_name: "Ada", email: "c@issm.test" }),
    ];
    const asc = selectUsersDirectoryPage(tied, { sort: { key: "full_name", direction: "asc" } });
    expect(asc.items.map((item) => item.id)).toEqual(["c", "a", "b"]);
    const desc = selectUsersDirectoryPage(tied, { sort: { key: "email", direction: "desc" } });
    expect(desc.items.map((item) => item.id)).toEqual(["c", "b", "a"]);
    expect(compareUsersDirectoryRows(tied[0]!, tied[1]!, { key: "full_name", direction: "desc" })).toBeGreaterThan(
      0,
    );
    expect(usersDirectoryOrderColumns({ key: "status", direction: "desc" })).toEqual({
      column: "status",
      ascending: false,
    });
    expect(usersDirectoryOrderColumns({ key: "__sno", direction: "desc" })).toEqual({
      column: "full_name",
      ascending: false,
    });
    expect(parseUsersDirectoryQuery({ sortKey: "campus", sortDirection: "asc" }).sort).toBeNull();
    expect(parseUsersDirectoryQuery({ sortKey: "id;drop", sortDirection: "asc" }).sort).toBeNull();
  });

  it("applies status, module, and role filters before the page window", () => {
    const active = selectUsersDirectoryPage(rows, {
      status: "ACTIVE",
      pageSize: 10,
      page: 1,
      institutionId: "inst-a",
    });
    expect(active.items.every((item) => item.status === "ACTIVE")).toBe(true);
    expect(active.meta.total).toBeLessThan(55);
    expect(active.meta.total).toBe(rows.filter((item) => item.status === "ACTIVE").length);

    const admissions = selectUsersDirectoryPage(rows, {
      module: "ADMISSIONS",
      page: 2,
      pageSize: 10,
      institutionId: "inst-a",
    });
    expect(admissions.items.every((item) => item.module_access.includes("ADMISSIONS"))).toBe(true);
    expect(admissions.meta.from).toBe(11);
    expect(admissions.meta.total).toBe(rows.filter((item) => item.module_access.includes("ADMISSIONS")).length);

    const faculty = selectUsersDirectoryPage(rows, {
      role: "FACULTY",
      pageSize: 10,
      page: 2,
      institutionId: "inst-a",
    });
    expect(faculty.items).toHaveLength(3);
    expect(faculty.meta).toMatchObject({ from: 11, to: 13, total: 13, page: 2 });
  });

  it("keeps inactive and suspended users unless a status filter removes them", () => {
    const all = selectUsersDirectoryPage(rows, { status: "ALL", pageSize: 100, institutionId: "inst-a" });
    expect(all.items.some((item) => item.status === "INACTIVE")).toBe(true);
    expect(all.items.some((item) => item.status === "SUSPENDED")).toBe(true);
    const suspended = selectUsersDirectoryPage(rows, { status: "SUSPENDED", institutionId: "inst-a" });
    expect(suspended.items.every((item) => item.status === "SUSPENDED")).toBe(true);
    expect(suspended.meta.total).toBe(suspended.items.length);
  });

  it("resets the page when filters change and preserves the other query", () => {
    const current = new URLSearchParams("category=module-admins&page=4&q=ada&sortKey=email&sortDirection=asc");
    const next = applyUsersDirectoryQueryToSearchParams(current, { status: "INACTIVE", resetPage: true });
    expect(next.get("page")).toBeNull();
    expect(next.get("status")).toBe("INACTIVE");
    expect(next.get("q")).toBe("ada");
    expect(next.get("category")).toBe("module-admins");
    expect(next.get("sortKey")).toBe("email");

    const sized = applyUsersDirectoryQueryToSearchParams(next, { page: 1, pageSize: 10, search: "" });
    expect(sized.get("page")).toBeNull();
    expect(sized.get("pageSize")).toBe("10");
    expect(sized.get("q")).toBeNull();
    expect(sized.get("status")).toBe("INACTIVE");
  });

  it("accepts 10/20/25/50/100 and falls back for any other size", () => {
    expect([...USERS_DIRECTORY_PAGE_SIZES]).toEqual([10, 20, 25, 50, 100]);
    for (const size of USERS_DIRECTORY_PAGE_SIZES) {
      const page = selectUsersDirectoryPage(rows, { pageSize: size, institutionId: "inst-a" });
      expect(page.meta.pageSize).toBe(size);
      expect(page.items).toHaveLength(Math.min(size, 55));
      expect(page.meta.total).toBe(55);
    }
    expect(parseUsersDirectoryQuery({ pageSize: 999 }).pageSize).toBe(25);
    expect(parseUsersDirectoryQuery({ pageSize: 30 }).pageSize).toBe(25);
    expect(operationalPageBounds(1, 100).pageSize).toBe(50);
    expect(operationalPageBounds(1, 100, 100).pageSize).toBe(100);
    expect(pageOperationalRows(rows, 1, 100, 100).items).toHaveLength(55);
  });

  it("counts the filtered institution, not the raw page or another tenant", () => {
    const mixed = [
      ...rows,
      row("other-1", { institution_id: "inst-b", full_name: "Other Campus" }),
      row("other-2", { institution_id: "inst-b", status: "INACTIVE" }),
    ];
    const page = selectUsersDirectoryPage(mixed, {
      institutionId: "inst-a",
      status: "ACTIVE",
      page: 2,
      pageSize: 10,
    });
    const expected = rows.filter((item) => item.status === "ACTIVE").length;
    expect(page.meta.total).toBe(expected);
    expect(page.items.every((item) => item.institution_id === "inst-a" && item.status === "ACTIVE")).toBe(true);
    expect(page.meta.total).not.toBe(page.items.length);
  });

  it("canonicalizes equivalent query strings", () => {
    const left = canonicalUsersDirectoryQuery(new URLSearchParams("q=ada&pageSize=50&status=ACTIVE"));
    const right = canonicalUsersDirectoryQuery(new URLSearchParams("status=ACTIVE&pageSize=50&q=ada"));
    expect(left).toBe(right);
  });
});

describe("Users directory server wiring", () => {
  const page = read("src/app/(protected)/super-admin/users/page.tsx");
  const workspace = read("src/components/super-admin/users-workspace.tsx");
  const service = read("src/server/services/global-admin/platform-access.ts");
  const table = read("src/components/datatable/issm-data-table.tsx");
  const css = read("src/app/globals.css");
  const shell = read("src/components/layout/issm-app-shell.tsx");
  const prefs = read("src/lib/ui/table-preferences.ts");

  it("loads one bounded page instead of the 1000-row client window", () => {
    expect(page.match(/listOperationalPlatformUsers\(/g)).toHaveLength(1);
    expect(page).not.toContain("listAllOperationalPlatformUsers");
    expect(page).not.toContain("maxPages");
    // Module Admins category may call listPlatformUsers for assign candidates;
    // the default Users directory must stay on the paged operational loader.
    expect(page).toContain('category === "module-admins"');
    expect(page).toContain("listPlatformUsers(500)");
    expect(page).toContain("parseUsersDirectoryQuery");
    expect(page).toContain("guardGlobalSuperAdminRoute");
    expect(workspace).toContain('mode="server"');
    expect(workspace).toContain("serverTotal={total}");
    expect(workspace).toContain("onServerQueryChange");
    expect(workspace).toContain("loading={navPending}");
    expect(service).toContain("loadDirectoryWindow");
    expect(service).toContain("pageRelationshipDirectory");
    expect(service).toContain('if (category === "all")');
    expect(service).toContain('.order("id", { ascending: true })');
    expect(service).toContain("run(corrected.from, corrected.from + corrected.pageSize - 1, false)");
  });

  it("keeps authorization on the server and out of browser storage", () => {
    expect(service).toContain("requireGlobalSuperAdmin");
    expect(service).toContain('.eq("institution_id", institutionId)');
    expect(service).toContain("assertSameInstitution");
    expect(service).toContain("You can only manage users in your institution.");
    expect(service).toContain("selectedOperationalCampusId");
    expect(workspace).toContain('data-action="VIEW"');
    expect(workspace).toContain('data-action="MANAGE_ACCESS"');
    expect(workspace).toContain('data-action="DEACTIVATE"');
    expect(workspace).toContain('data-action="ACTIVATE"');
    expect(workspace).toContain("setPlatformUserStatusAction");
    expect(workspace).not.toContain("localStorage");
    expect(page).not.toContain("localStorage");
    expect(prefs).toContain("issm.table.pageSize.");
    expect(prefs).toContain("Never persist PII");
  });

  it("preserves the Users wheel owner, horizontal scroll, and mobile drawer", () => {
    expect(table).toContain('closest(".issm-users-directory")');
    expect(table).toContain('addEventListener("wheel", onWheel, { passive: false })');
    expect(table).toContain("content.scrollTop = next");
    expect(css).toMatch(/\.issm-users-directory \.issm-datatable__scroll\s*\{[\s\S]*?overflow-x:\s*auto/);
    expect(css).toMatch(/\.issm-users-directory \.issm-datatable__scroll\s*\{[\s\S]*?overflow-y:\s*clip/);
    expect(css).toContain("min-width: 920px");
    expect(shell).toContain("issm-drawer-close");
    expect(shell).toContain("data-nav-open");
    expect(css).toContain("Shared mobile drawer");
  });

  it("orders numbered names, duplicate names, and nulls without repeating a page row", () => {
    expect(usersDirectorySortKey("User 2") < usersDirectorySortKey("User 10")).toBe(true);
    expect(usersDirectorySortKey("User 02")).toBe(usersDirectorySortKey("User 2"));
    expect(usersDirectorySortKey(null)).toBe(usersDirectorySortKey(""));
    expect(usersDirectorySortKey("Ada")).toBe(usersDirectorySortKey("ada"));
    expect(
      compareUsersDirectoryRows(
        { id: "c", full_name: "Ada", email: "c@issm.test", status: "ACTIVE" },
        { id: "d", full_name: "Ada", email: "d@issm.test", status: "ACTIVE" },
        { key: "full_name", direction: "asc" },
      ),
    ).toBeLessThan(0);

    const rows = [
      row("b", { full_name: "User 10" }),
      row("a", { full_name: "User 2" }),
      ...Array.from({ length: 10 }, (_, index) => row(`n${index}`, { full_name: `Name ${index}` })),
    ];
    const first = selectUsersDirectoryPage(rows, { page: 1, pageSize: 10, sort: { key: "full_name", direction: "asc" } });
    const second = selectUsersDirectoryPage(rows, { page: 2, pageSize: 10, sort: { key: "full_name", direction: "asc" } });
    const seen = [...first.items, ...second.items].map((item) => item.id);
    expect(seen).toHaveLength(rows.length);
    expect(new Set(seen).size).toBe(rows.length);
    expect(first.items.some((item) => second.items.some((other) => other.id === item.id))).toBe(false);
    const user2 = seen.indexOf("a");
    const user10 = seen.indexOf("b");
    expect(user2).toBeGreaterThanOrEqual(0);
    expect(user2).toBeLessThan(user10);
  });
});
