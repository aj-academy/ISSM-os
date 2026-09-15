import { expect, test } from "@playwright/test";

test("student and faculty management routes stay protected", async ({ page }) => {
  await page.goto("/academics/super-admin/students");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/academics/super-admin/faculty");
  await expect(page).toHaveURL(/\/login/);
});

test("student own-profile route stays protected and mobile-safe", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/academics/student/profile");
  await expect(page).toHaveURL(/\/login/);
});
