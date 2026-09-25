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

test("unauthenticated Applications redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/applications");
  await expect(page).toHaveURL(/\/admissions\/login/);
});

test("unauthenticated Application detail redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/applications/00000000-0000-4000-8000-000000000001");
  await expect(page).toHaveURL(/\/admissions\/login/);
});

test("unauthenticated Applicant detail redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/applicants/00000000-0000-4000-8000-000000000001");
  await expect(page).toHaveURL(/\/admissions\/login/);
});

test("unauthenticated Leads redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/leads");
  await expect(page).toHaveURL(/\/admissions\/login/);
});

test("unauthenticated Lead detail redirects to Admissions login", async ({ page }) => {
  await page.goto("/admissions/leads/00000000-0000-4000-8000-000000000001");
  await expect(page).toHaveURL(/\/admissions\/login/);
});
