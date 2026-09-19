import { expect, test } from "@playwright/test";

test("unauthenticated Admissions dashboard redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/dashboard");
  await expect(page).toHaveURL(/\/admissions\/login/);
});

test("unauthenticated Team Access redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/team");
  await expect(page).toHaveURL(/\/admissions\/login/);
});

test("unauthenticated Admissions Setup redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/settings");
  await expect(page).toHaveURL(/\/admissions\/login/);
});
