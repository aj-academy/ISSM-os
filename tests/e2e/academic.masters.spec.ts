import { expect, test } from "@playwright/test";

test("Academic Masters is a protected Super Admin route", async ({ page }) => {
  await page.goto("/academics/super-admin/academic");
  await expect(page).toHaveURL(/\/login/);
});

test("public pages do not expose invented ISSM programme names", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText("MBA")).toHaveCount(0);
  await expect(page.getByText("PGDM")).toHaveCount(0);
});
