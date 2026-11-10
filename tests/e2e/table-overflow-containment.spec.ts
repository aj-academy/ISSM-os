import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Auth-free layout fixture: proves shared CSS keeps wide tables scrolling
 * inside their wraps without expanding document.documentElement.
 */
const VIEWPORTS = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1280x720", width: 1280, height: 720 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "375x667", width: 375, height: 667 },
] as const;

function fixtureHtml(css: string) {
  const rows = Array.from({ length: 40 }, (_, i) => {
    const n = i + 1;
    return `<tr class="${n % 2 ? "is-odd" : "is-even"}"><td class="issm-datatable__sno">${n}</td><td>User ${n}</td><td>user${n}@issm.test</td><td>Active</td><td>GSA</td><td>Admissions</td><td>Officer</td><td>Campus ${n % 3 || "Not Assigned"}</td><td><button type="button">View</button></td></tr>`;
  }).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>${css}</style>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; }
  .issm-sidebar { background: #111827; color: #fff; }
  .issm-sidebar > .min-h-0 { height: 100%; }
  .fixture-nav a { display: block; padding: 10px 12px; color: #fff; text-decoration: none; }
</style>
</head>
<body>
  <div class="issm-shell issm-shell-academics">
    <aside class="issm-sidebar">
      <div class="min-h-0 fixture-nav">
        ${Array.from({ length: 24 }, (_, i) => `<a href="#n${i}">Nav item ${i + 1}</a>`).join("")}
      </div>
    </aside>
    <div class="issm-main">
      <div class="issm-content">
        <header class="issm-page-head"><h1>Users / Access</h1></header>
        <div class="issm-datatable" data-issm-datatable="users-access-table">
          <div class="issm-datatable__toolbar">
            <select aria-label="Rows per page"><option>25</option></select>
            <input aria-label="Search" class="issm-datatable__control issm-datatable__search" />
          </div>
          <div class="issm-datatable__scroll">
            <table id="users-access-table" class="issm-datatable__table">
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
          <div class="issm-datatable__footer"><p>Showing 1 to 40 of 40 entries</p></div>
        </div>
        <div class="issm-table-wrap" data-issm-table-scroll="placement" style="margin-top: 1rem;">
          <table>
            <thead><tr><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th><th>Actions</th></tr></thead>
            <tbody>
              ${Array.from({ length: 30 }, (_, i) => `<tr><td>R${i}</td><td>wide</td><td>content</td><td>cell</td><td>value</td><td>Go</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

test.describe("table overflow containment fixtures", () => {
  for (const vp of VIEWPORTS) {
    test(`no document X overflow @ ${vp.name}`, async ({ page }) => {
      const raw = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
      // Fixture cannot resolve Tailwind @import; keep token + layout rules only.
      const css = raw.replace(/@import\s+["'][^"']+["'];?/g, "");
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.setContent(fixtureHtml(css), { waitUntil: "domcontentloaded" });

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const body = document.body;
        const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
        const wrap = document.querySelector(".issm-table-wrap") as HTMLElement | null;
        const actions = document.querySelector(
          ".issm-datatable__table thead th:last-child",
        ) as HTMLElement | null;
        const sticky = document.querySelector(
          ".issm-datatable__table thead th",
        ) as HTMLElement | null;
        return {
          docScrollWidth: doc.scrollWidth,
          docClientWidth: doc.clientWidth,
          bodyScrollWidth: body.scrollWidth,
          tableScrollOverflowX: scroll
            ? getComputedStyle(scroll).overflowX
            : null,
          tableCanScrollX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
          wrapCanScrollY: wrap ? wrap.scrollHeight > wrap.clientHeight + 1 : false,
          stickyPosition: sticky ? getComputedStyle(sticky).position : null,
          actionsPresent: Boolean(actions),
        };
      });

      expect(
        metrics.docScrollWidth,
        `document X overflow @ ${vp.name}: scroll=${metrics.docScrollWidth} client=${metrics.docClientWidth}`,
      ).toBeLessThanOrEqual(metrics.docClientWidth + 1);
      expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.docClientWidth + 1);
      expect(["auto", "scroll", "overlay"]).toContain(metrics.tableScrollOverflowX);
      expect(metrics.stickyPosition).toBe("sticky");
      expect(metrics.actionsPresent).toBeTruthy();

      if (vp.width < 920) {
        expect(metrics.tableCanScrollX).toBeTruthy();
      }

      const scroll = page.locator(".issm-datatable__scroll");
      await scroll.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
        el.scrollTop = el.scrollHeight;
      });
      await expect(page.locator(".issm-datatable__table thead th:last-child")).toBeVisible();
      await expect(page.locator(".issm-datatable__table tbody tr").last()).toBeVisible();
    });
  }
});
