import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  filterAndSortIssmDataTableRows,
  paginateIssmDataTableRows,
  type IssmDataTableColumn,
} from "@/lib/datatable/initialize-datatable";

type Row = { id: string; name: string; email: string };

const columns: IssmDataTableColumn<Row>[] = [
  { key: "name", label: "Name", getValue: (row) => row.name },
  { key: "email", label: "Email", getValue: (row) => row.email },
];

const allRows: Row[] = Array.from({ length: 55 }, (_, index) => ({
  id: String(index + 1),
  name: `User ${String(index + 1).padStart(2, "0")}`,
  email: `user${index + 1}@issm.test`,
}));

function fixtureHtml(css: string) {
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
  .issm-datatable__scroll { max-height: 220px !important; overflow: auto !important; }
  .issm-datatable__table tbody tr { height: 44px; }
</style>
</head>
<body>
  <div class="issm-shell issm-shell-academics">
    <aside class="issm-sidebar"><div class="min-h-0"><a href="#n">Nav</a></div></aside>
    <div class="issm-main">
      <div class="issm-content">
        <div class="issm-page-stack">
          <div class="issm-table-workspace">
            <div class="issm-datatable" data-issm-datatable="fixture" data-page="1" data-page-size="25" data-page-row-count="0" data-total="55">
              <div class="issm-datatable__toolbar">
                <select aria-label="Rows per page" data-testid="issm-datatable-page-size">
                  <option value="10">10</option>
                  <option value="20">20</option>
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                </select>
                <input data-testid="issm-datatable-search" aria-label="Search" class="issm-datatable__control issm-datatable__search" />
              </div>
              <div class="issm-datatable__scroll" data-testid="issm-datatable-scroll">
                <table class="issm-datatable__table">
                  <thead><tr><th>SNO</th><th>Name</th><th>Email</th><th>Actions</th></tr></thead>
                  <tbody data-testid="issm-datatable-body"></tbody>
                </table>
              </div>
              <div class="issm-datatable__footer" data-testid="issm-datatable-footer">
                <p data-testid="issm-datatable-entries"></p>
                <div class="issm-datatable__pager">
                  <button type="button" data-testid="issm-datatable-prev" aria-label="Previous page">Prev</button>
                  <span data-testid="issm-datatable-page-label"></span>
                  <button type="button" data-testid="issm-datatable-next" aria-label="Next page">Next</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <script>
    window.__ROWS__ = ${JSON.stringify(allRows)};
    window.__STATE__ = { page: 1, pageSize: 25, search: "" };
    function paginate(rows, page, pageSize) {
      const safeSize = Math.max(1, Math.floor(pageSize) || 1);
      const total = rows.length;
      const totalPages = Math.max(1, Math.ceil(total / safeSize) || 1);
      const safePage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
      const start = (safePage - 1) * safeSize;
      const items = rows.slice(start, start + safeSize);
      return { page: safePage, pageSize: safeSize, total, totalPages, from: total ? start + 1 : 0, to: total ? start + items.length : 0, items };
    }
    function prepared() {
      const needle = window.__STATE__.search.trim().toLowerCase();
      if (!needle) return window.__ROWS__.slice();
      return window.__ROWS__.filter((row) =>
        row.name.toLowerCase().includes(needle) || row.email.toLowerCase().includes(needle)
      );
    }
    function render() {
      const root = document.querySelector("[data-issm-datatable]");
      const scroll = document.querySelector("[data-testid='issm-datatable-scroll']");
      const body = document.querySelector("[data-testid='issm-datatable-body']");
      const entries = document.querySelector("[data-testid='issm-datatable-entries']");
      const label = document.querySelector("[data-testid='issm-datatable-page-label']");
      const prev = document.querySelector("[data-testid='issm-datatable-prev']");
      const next = document.querySelector("[data-testid='issm-datatable-next']");
      const filtered = prepared();
      const windowed = paginate(filtered, window.__STATE__.page, window.__STATE__.pageSize);
      window.__STATE__.page = windowed.page;
      root.dataset.page = String(windowed.page);
      root.dataset.pageSize = String(windowed.pageSize);
      root.dataset.pageRowCount = String(windowed.items.length);
      root.dataset.total = String(windowed.total);
      body.innerHTML = windowed.items.length
        ? windowed.items.map((row, index) =>
            '<tr data-testid="issm-datatable-row"><td class="issm-datatable__sno">' +
            (windowed.from + index) +
            '</td><td>' + row.name + '</td><td>' + row.email + '</td><td>View</td></tr>'
          ).join("")
        : '<tr><td colspan="4" class="issm-datatable__empty">No records match the current search.</td></tr>';
      entries.textContent = windowed.total === 0
        ? "Showing 0 entries"
        : ("Showing " + windowed.from + " to " + windowed.to + " of " + windowed.total + " entries");
      label.textContent = "Page " + windowed.page + " of " + windowed.totalPages;
      prev.disabled = windowed.page <= 1;
      next.disabled = windowed.page >= windowed.totalPages;
      if (scroll) { scroll.scrollTop = 0; scroll.scrollLeft = 0; }
    }
    document.querySelector("[data-testid='issm-datatable-page-size']").addEventListener("change", (event) => {
      window.__STATE__.pageSize = Number(event.target.value);
      window.__STATE__.page = 1;
      render();
    });
    document.querySelector("[data-testid='issm-datatable-search']").addEventListener("input", (event) => {
      window.__STATE__.search = event.target.value;
      window.__STATE__.page = 1;
      render();
    });
    document.querySelector("[data-testid='issm-datatable-prev']").addEventListener("click", () => {
      window.__STATE__.page = Math.max(1, window.__STATE__.page - 1);
      render();
    });
    document.querySelector("[data-testid='issm-datatable-next']").addEventListener("click", () => {
      window.__STATE__.page = window.__STATE__.page + 1;
      render();
    });
    render();
  </script>
</body>
</html>`;
}

test.describe("IssmDataTable pagination fixture", () => {
  test("page size windows rows and page change resets scrollTop", async ({ page }) => {
    // Keep helper contracts in sync with the fixture algorithm.
    expect(paginateIssmDataTableRows(allRows, 1, 10).items).toHaveLength(10);
    expect(paginateIssmDataTableRows(allRows, 6, 10).items).toHaveLength(5);
    expect(filterAndSortIssmDataTableRows(allRows, columns, "user 03", null)).toHaveLength(1);

    const raw = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    const css = raw.replace(/@import\s+["'][^"']+["'];?/g, "");
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.setContent(fixtureHtml(css), { waitUntil: "domcontentloaded" });

    for (const size of [10, 20, 50] as const) {
      await page.getByTestId("issm-datatable-page-size").selectOption(String(size));
      const count = await page.locator('[data-testid="issm-datatable-row"]').count();
      expect(count).toBe(size);
      const meta = await page.locator("[data-issm-datatable]").getAttribute("data-page-row-count");
      expect(Number(meta)).toBe(size);
      await expect(page.getByTestId("issm-datatable-page-label")).toHaveText("Page 1 of " + Math.ceil(55 / size));
    }

    await page.getByTestId("issm-datatable-page-size").selectOption("10");
    await page.evaluate(() => {
      const scroll = document.querySelector("[data-testid='issm-datatable-scroll']") as HTMLElement;
      scroll.scrollTop = 400;
    });
    expect(await page.evaluate(() => (document.querySelector("[data-testid='issm-datatable-scroll']") as HTMLElement).scrollTop)).toBeGreaterThan(0);
    await page.getByTestId("issm-datatable-next").click();
    await expect(page.getByTestId("issm-datatable-page-label")).toHaveText("Page 2 of 6");
    expect(await page.evaluate(() => (document.querySelector("[data-testid='issm-datatable-scroll']") as HTMLElement).scrollTop)).toBe(0);
    expect(await page.locator('[data-testid="issm-datatable-row"]').count()).toBe(10);

    // Final short page.
    for (let i = 0; i < 4; i += 1) await page.getByTestId("issm-datatable-next").click();
    await expect(page.getByTestId("issm-datatable-page-label")).toHaveText("Page 6 of 6");
    expect(await page.locator('[data-testid="issm-datatable-row"]').count()).toBe(5);

    // Document remains locked under shell ownership CSS.
    const doc = await page.evaluate(() => {
      window.scrollTo(99999, 99999);
      document.documentElement.scrollTop = 99999;
      document.body.scrollTop = 99999;
      return {
        x: Math.max(document.documentElement.scrollLeft, document.body.scrollLeft, window.scrollX),
        y: Math.max(document.documentElement.scrollTop, document.body.scrollTop, window.scrollY),
      };
    });
    expect(doc.x).toBe(0);
    expect(doc.y).toBe(0);
  });
});
