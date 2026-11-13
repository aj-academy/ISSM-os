import { expect, test } from "@playwright/test";

/**
 * Unauthenticated timings only. These measure the proxy redirect, not
 * authenticated page data. Turbopack compilation is not a production benchmark.
 */
const routes = [
  "/academics/admin",
  "/academics/admin/students",
  "/academics/admin/faculty",
  "/academics/admin/timetable",
  "/academics/admin/attendance",
  "/academics/admin/assessments",
  "/academics/admin/marks",
  "/academics/admin/documents",
  "/academics/admin/assessments/reports",
];

test.describe("academics navigation redirects", () => {
  test.describe.configure({ timeout: 120_000 });

  test("protected academics routes return to the academics login", async ({ page }) => {
    for (const route of routes) {
      const started = Date.now();
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      const elapsed = Date.now() - started;
      expect(response?.status(), route).toBeLessThan(400);
      await expect(page).toHaveURL(/\/academics\/login\?next=/);
      const next = new URL(page.url()).searchParams.get("next") ?? "";
      expect(next.startsWith(route), `${route} -> ${next} (${elapsed}ms)`).toBe(true);
      expect(elapsed, route).toBeLessThan(30_000);
    }
  });

  for (const width of [390, 768, 1366, 1440]) {
    test(`login after redirect has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/academics/admin/documents", { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/academics\/login/);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
});
