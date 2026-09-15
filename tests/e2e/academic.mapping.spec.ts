import { expect, test } from "@playwright/test";

test("academic mapping routes stay protected", async ({ page }) => {
  await page.goto("/super-admin/mappings");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/faculty/classes");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/coordinator/enrolments");
  await expect(page).toHaveURL(/\/login/);
});
