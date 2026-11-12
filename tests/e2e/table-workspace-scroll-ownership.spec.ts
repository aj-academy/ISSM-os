import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Auth-free Users-like workspace fixture: document must not scroll H or V;
 * only `.issm-datatable__scroll` owns both axes on desktop/tablet.
 */
const DESKTOP = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1280x720", width: 1280, height: 720 },
  { name: "1024x768", width: 1024, height: 768 },
] as const;

const MOBILE = [
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "375x667", width: 375, height: 667 },
] as const;

function fixtureHtml(css: string) {
  const rows = Array.from({ length: 60 }, (_, i) => {
    const n = i + 1;
    return `<tr class="${n % 2 ? "is-odd" : "is-even"}"><td class="issm-datatable__sno">${n}</td><td>User ${n}</td><td>user${n}@issm.test</td><td>Active</td><td>GSA</td><td>Admissions</td><td>Officer</td><td>Campus ${n % 3}</td><td><button type="button">View</button></td></tr>`;
  }).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>${css}</style>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { font-family: system-ui, sans-serif; }
  .issm-sidebar { background: #fff; border-right: 1px solid #ddd; }
</style>
</head>
<body>
  <div class="issm-shell issm-shell-academics" data-sidebar-collapsed="true" data-nav-open="false">
    <aside class="issm-sidebar">
      <div class="issm-brand issm-brand-logo-only" data-issm-brand="institution">
        <div class="issm-brand-main">
          <span class="issm-brand-logo-frame">
            <img class="issm-brand-logo" src="/issm-logo.png" alt="ISSM Business School logo" width="148" height="93" />
          </span>
        </div>
      </div>
      <div class="min-h-0">
        <a class="issm-nav-btn issm-nav-btn-active" href="#users">Users</a>
      </div>
    </aside>
    <div class="issm-main">
      <div class="issm-content">
        <div class="issm-table-workspace" data-issm-table-workspace="users">
          <div class="shrink-0">
            <label>Status <select><option>All</option></select></label>
            <input aria-label="Filter search" />
          </div>
          <div class="issm-datatable" data-issm-datatable="users-access-table">
            <div class="issm-datatable__toolbar">
              <select aria-label="Rows per page"><option>25</option></select>
              <input aria-label="Search" class="issm-datatable__control issm-datatable__search" />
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
            <div class="issm-datatable__footer"><p>Showing 1 to 60 of 60 entries</p></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function openFixture(page: import("@playwright/test").Page) {
  const raw = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
  const css = raw.replace(/@import\s+["'][^"']+["'];?/g, "");
  await page.setContent(fixtureHtml(css), { waitUntil: "domcontentloaded" });
}

test.describe("table workspace scroll ownership (auth-free)", () => {
  for (const vp of DESKTOP) {
    test(`document locked; table owns H+V @ ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openFixture(page);

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const body = document.body;
        const shell = document.querySelector(".issm-shell") as HTMLElement | null;
        const content = document.querySelector(".issm-content") as HTMLElement | null;
        const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
        const logo = document.querySelector(".issm-brand-logo") as HTMLElement | null;
        return {
          docOverflowX: doc.scrollWidth > doc.clientWidth + 1,
          docOverflowY: doc.scrollHeight > doc.clientHeight + 1,
          bodyOverflowX: body.scrollWidth > body.clientWidth + 1,
          bodyOverflowY: body.scrollHeight > body.clientHeight + 1,
          shellHeight: shell ? Math.round(shell.getBoundingClientRect().height) : 0,
          contentOverflowY: content ? getComputedStyle(content).overflowY : "",
          tableClientHeight: scroll ? Math.round(scroll.clientHeight) : 0,
          tableCanScrollX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
          tableCanScrollY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
          tableOverflow: scroll ? getComputedStyle(scroll).overflow : "",
          logoWidth: logo ? Math.round(logo.getBoundingClientRect().width) : 0,
          logoHeight: logo ? Math.round(logo.getBoundingClientRect().height) : 0,
          viewportH: window.innerHeight,
        };
      });

      expect(metrics.docOverflowX, `doc X @ ${vp.name}`).toBe(false);
      expect(metrics.docOverflowY, `doc Y @ ${vp.name}`).toBe(false);
      expect(metrics.bodyOverflowX).toBe(false);
      expect(metrics.bodyOverflowY).toBe(false);
      expect(Math.abs(metrics.shellHeight - metrics.viewportH)).toBeLessThanOrEqual(2);
      expect(["hidden", "clip"]).toContain(metrics.contentOverflowY);
      expect(["auto", "scroll", "overlay"]).toContain(metrics.tableOverflow);
      expect(metrics.tableClientHeight).toBeGreaterThan(120);
      expect(metrics.tableCanScrollX).toBe(true);
      expect(metrics.tableCanScrollY).toBe(true);
      expect(metrics.logoWidth).toBeGreaterThanOrEqual(48);
      expect(metrics.logoHeight).toBeGreaterThanOrEqual(28);

      const scroll = page.locator(".issm-datatable__scroll");
      await scroll.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
        el.scrollTop = el.scrollHeight;
      });
      await expect(page.locator(".issm-datatable__table thead th:last-child")).toBeVisible();
      await expect(page.locator(".issm-datatable__table tbody tr").last()).toBeVisible();
      await expect(page.locator(".issm-datatable__toolbar")).toBeVisible();
      await expect(page.locator(".issm-datatable__footer")).toBeVisible();
    });
  }

  for (const vp of MOBILE) {
    test(`mobile keeps accessible scrolling @ ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openFixture(page);

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
        return {
          docOverflowX: doc.scrollWidth > doc.clientWidth + 1,
          tableOverflowX: scroll ? getComputedStyle(scroll).overflowX : "",
        };
      });

      expect(metrics.docOverflowX).toBe(false);
      expect(["auto", "scroll", "overlay"]).toContain(metrics.tableOverflowX);
    });
  }
});
