import { expect, test } from "@playwright/test";

const routes = [
  "/placements/student-data",
  "/placements/companies",
  "/placements/drives",
  "/placements/reports",
];

test.describe("placements owner routes", () => {
  test.describe.configure({ timeout: 120_000 });

  test("protected routes return to the placements login", async ({ page }) => {
    for (const route of routes) {
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      expect(response?.status(), route).toBeLessThan(400);
      await expect(page).toHaveURL(/\/placements\/login\?next=/);
      const next = new URL(page.url()).searchParams.get("next") ?? "";
      expect(next.startsWith(route)).toBe(true);
    }
  });

  for (const width of [390, 768, 1366, 1440]) {
    test(`placements login has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/placements/student-data", { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/placements\/login/);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
});
