import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Fixture regression for optional nested table-workspace H+V mode:
 * .issm-content > .issm-page-stack > .issm-table-workspace > .issm-datatable
 *
 * Live GSA Users / Access now uses `.issm-users-directory` (content Y + table X).
 * This fixture keeps the nested CSS path from regressing for other consumers.
 */
const DESKTOP = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1280x720", width: 1280, height: 720 },
] as const;

function usersShellHtml(css: string, collapsed: boolean) {
  const rows = Array.from({ length: 80 }, (_, i) => {
    const n = i + 1;
    return `<tr class="${n % 2 ? "is-odd" : "is-even"}"><td class="issm-datatable__sno">${n}</td><td>User ${n}</td><td>user${n}@issm.test</td><td>Active</td><td>Global Super Admin</td><td>Admissions, Academics</td><td>Officer</td><td>Campus ${n % 3}</td><td><button type="button">View</button></td></tr>`;
  }).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>${css}</style>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; }
</style>
</head>
<body>
  <div class="issm-shell issm-shell-academics scrollbar-hidden" data-sidebar-collapsed="${collapsed ? "true" : "false"}" data-nav-open="false">
    <aside class="issm-sidebar">
      <div class="issm-brand issm-brand-logo-only" data-issm-brand="institution">
        <div class="issm-brand-main">
          <span class="issm-brand-logo-frame">
            <img class="issm-brand-logo" src="/issm-logo.png" alt="ISSM Business School logo" width="148" height="93" />
          </span>
        </div>
      </div>
      <div class="min-h-0">
        <a class="issm-nav-btn" href="#dashboard">Dashboard</a>
        <a class="issm-nav-btn issm-nav-btn-active" href="#users">Users</a>
        <a class="issm-nav-btn" href="#organization">Organization</a>
      </div>
      <div class="issm-side-user"><b>Global Super Admin</b></div>
    </aside>
    <div class="issm-main">
      <div class="issm-content scrollbar-hidden">
        <div class="issm-page-stack">
          <header class="shrink-0">
            <h1>Users / Access</h1>
            <p>Manage platform users and module access.</p>
          </header>
          <div class="issm-table-workspace" data-issm-table-workspace="users">
            <div class="shrink-0 grid" style="display:grid;gap:8px;grid-template-columns:repeat(3,minmax(0,1fr))">
              <label>Status <select><option>All</option></select></label>
              <label>Module <select><option>All</option></select></label>
              <label>Role <select><option>All</option></select></label>
            </div>
            <div class="issm-datatable" data-issm-datatable="users-access-table">
              <div class="issm-datatable__toolbar">
                <select aria-label="Rows per page"><option>100</option></select>
                <input aria-label="Search" class="issm-datatable__control issm-datatable__search" placeholder="Search..." />
              </div>
              <div class="issm-datatable__scroll">
                <table id="users-access-table" class="issm-datatable__table" style="min-width:2200px">
                  <thead>
                    <tr>
                      <th>SNO</th><th>Name</th><th>Email</th><th>Status</th>
                      <th>Platform Role</th><th>Module Access</th><th>Module Roles</th>
                      <th>Campus</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>${rows}</tbody>
                </table>
              </div>
              <div class="issm-datatable__footer"><p>Showing 1 to 80 of 80 entries</p></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function openUsersShell(page: import("@playwright/test").Page, collapsed: boolean) {
  const raw = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  const css = raw.replace(/@import\s+["'][^"']+["'];?/g, "");
  await page.setContent(usersShellHtml(css, collapsed), { waitUntil: "domcontentloaded" });
}

test.describe("GSA Users real-shell scroll ownership", () => {
  for (const vp of DESKTOP) {
    for (const collapsed of [false, true] as const) {
      test(`document locked; table owns H+V (${collapsed ? "collapsed" : "expanded"}) @ ${vp.name}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await openUsersShell(page, collapsed);

        const before = await page.evaluate(() => {
          const doc = document.documentElement;
          const body = document.body;
          const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
          const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
          const stack = document.querySelector(".issm-page-stack") as HTMLElement | null;
          return {
            docOverflowX: doc.scrollWidth > doc.clientWidth + 1,
            docOverflowY: doc.scrollHeight > doc.clientHeight + 1,
            bodyOverflowX: body.scrollWidth > body.clientWidth + 1,
            bodyOverflowY: body.scrollHeight > body.clientHeight + 1,
            docScrollLeft: doc.scrollLeft || body.scrollLeft,
            docScrollTop: doc.scrollTop || body.scrollTop,
            sidebarLeft: sidebar ? Math.round(sidebar.getBoundingClientRect().left) : -1,
            tableClientHeight: scroll ? Math.round(scroll.clientHeight) : 0,
            tableScrollHeight: scroll ? Math.round(scroll.scrollHeight) : 0,
            tableClientWidth: scroll ? Math.round(scroll.clientWidth) : 0,
            tableScrollWidth: scroll ? Math.round(scroll.scrollWidth) : 0,
            tableCanScrollX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
            tableCanScrollY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
            tableOverflow: scroll ? getComputedStyle(scroll).overflow : "",
            contentOverflow: getComputedStyle(document.querySelector(".issm-content")!).overflow,
            stackMinHeight: stack ? getComputedStyle(stack).minHeight : "",
          };
        });

        expect(before.docOverflowX, `doc X ${vp.name}`).toBe(false);
        expect(before.docOverflowY, `doc Y ${vp.name}`).toBe(false);
        expect(before.bodyOverflowX).toBe(false);
        expect(before.bodyOverflowY).toBe(false);
        expect(before.docScrollLeft).toBe(0);
        expect(before.sidebarLeft).toBeGreaterThanOrEqual(0);
        // Scrollport must receive a real flex height — not collapse to ~0.
        expect(before.tableClientHeight, `scrollport height @ ${vp.name}`).toBeGreaterThan(120);
        expect(before.tableScrollHeight).toBeGreaterThan(before.tableClientHeight + 20);
        expect(before.tableScrollWidth).toBeGreaterThan(before.tableClientWidth + 20);
        expect(before.tableCanScrollX).toBe(true);
        expect(before.tableCanScrollY).toBe(true);
        expect(["auto", "scroll", "overlay"]).toContain(before.tableOverflow);
        expect(["hidden", "clip"]).toContain(before.contentOverflow);

        const scroll = page.locator(".issm-datatable__scroll");
        await scroll.evaluate((el) => {
          el.scrollLeft = el.scrollWidth;
          el.scrollTop = el.scrollHeight;
        });

        const after = await page.evaluate(() => {
          const doc = document.documentElement;
          const body = document.body;
          const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
          const scrollEl = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
          return {
            docScrollLeft: doc.scrollLeft || body.scrollLeft,
            docScrollTop: doc.scrollTop || body.scrollTop,
            sidebarLeft: sidebar ? Math.round(sidebar.getBoundingClientRect().left) : -1,
            tableScrollLeft: scrollEl?.scrollLeft ?? 0,
            tableScrollTop: scrollEl?.scrollTop ?? 0,
            docOverflowX: doc.scrollWidth > doc.clientWidth + 1,
          };
        });

        expect(after.docScrollLeft).toBe(0);
        expect(after.docScrollTop).toBe(0);
        expect(after.sidebarLeft).toBe(before.sidebarLeft);
        expect(after.tableScrollLeft).toBeGreaterThan(0);
        expect(after.tableScrollTop).toBeGreaterThan(0);
        expect(after.docOverflowX).toBe(false);

        await expect(page.locator(".issm-datatable__table thead th").first()).toBeVisible();
        await expect(page.locator(".issm-datatable__table thead th:last-child")).toBeVisible();
        await expect(page.locator(".issm-datatable__table tbody tr").last()).toBeVisible();
        await expect(page.getByRole("heading", { name: "Users / Access" })).toBeVisible();
        await expect(page.locator(".issm-datatable__footer")).toBeVisible();
      });
    }
  }
});
