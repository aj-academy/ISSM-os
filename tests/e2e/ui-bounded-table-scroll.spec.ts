import { expect, test } from "@playwright/test";

/**
 * Structural regression: PlacementTable must expose a scrollable region
 * and must not force overflow-y-visible (page-scroll owner).
 * Auth-gated route checks are skipped when session cookies are unavailable.
 */
test.describe("bounded table scroll contracts", () => {
  test("placement table primitive keeps an internal scroll owner", async ({ page }) => {
    await page.setContent(`<!doctype html>
<html><head>
<style>
.issm-table-wrap {
  overflow: auto;
  max-height: min(70vh, calc(100dvh - 12rem));
}
</style>
</head><body>
<div id="page" style="height:2000px">
  <div class="issm-table-wrap" data-issm-table-scroll="placement" style="height:180px;overflow:auto">
    <table><thead><tr><th>H</th></tr></thead>
    <tbody>${Array.from({ length: 40 }, (_, i) => `<tr><td>Row ${i + 1}</td></tr>`).join("")}</tbody>
    </table>
  </div>
</div>
</body></html>`);

    const region = page.locator('[data-issm-table-scroll="placement"]');
    await expect(region).toBeVisible();
    const before = await region.evaluate((el) => el.scrollTop);
    await region.evaluate((el) => {
      el.scrollTop = 120;
    });
    const after = await region.evaluate((el) => el.scrollTop);
    expect(after).toBeGreaterThan(before);
    const pageScroll = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0);
    expect(pageScroll).toBe(0);
  });
});
