import { expect, test } from "@playwright/test";

test("academic mapping routes stay protected", async ({ page }) => {
  await page.goto("/academics/super-admin/mappings");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/academics/faculty/classes");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/academics/coordinator/enrolments");
  await expect(page).toHaveURL(/\/login/);
});
