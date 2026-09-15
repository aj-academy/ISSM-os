import { expect, test } from "@playwright/test";

test("role dashboards stay protected", async ({ page }) => {
  for (const route of ["/super-admin", "/coordinator", "/faculty", "/student"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
  }
});

test("student home stays protected on a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/student");
  await expect(page).toHaveURL(/\/login/);
});
