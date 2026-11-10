import { expect, test } from "@playwright/test";
import { envCred, globalSuperAdminLogin, logoutToGateway } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";
import path from "node:path";
import fs from "node:fs";

loadLocalEnv();

/**
 * Visual QA: Users content-vertical-scroll vs Admissions Data reference.
 * Screenshots land under test-results/users-content-scroll/.
 */

const OUT = path.join(process.cwd(), "test-results", "users-content-scroll");

async function shot(page: import("@playwright/test").Page, name: string) {
  fs.mkdirSync(OUT, { recursive: true });
  await page.screenshot({
    path: path.join(OUT, `${name}.png`),
    fullPage: false,
  });
}

test.describe("Users content scroll screenshots (QA)", () => {
  test.describe.configure({ timeout: 360_000 });

  test("Users vs Admissions vertical scroll captures", async ({ page }) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    expect(url).toMatch(/wfjfqrhrvfxhtehipnwv/);
    expect(url).not.toMatch(/ulfpefapjpglqrqbmgxp/);

    const gsa = envCred(["DEV_GSA_EMAIL"], ["DEV_GSA_PASSWORD"]);
    test.skip(!gsa.email || !gsa.password, "DEV_GSA missing");

    await page.setViewportSize({ width: 1648, height: 900 });
    await globalSuperAdminLogin(page, gsa.email, gsa.password, "/super-admin/users");
    await expect(page.getByTestId("issm-datatable-scroll")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(".issm-users-directory")).toBeVisible();

    await page.getByTestId("issm-datatable-page-size").selectOption("25");
    await expect
      .poll(async () =>
        page.locator("[data-issm-datatable]").getAttribute("data-page-size"),
      )
      .toBe("25");
    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    });
    await shot(page, "01-users-25-top");

    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = Math.min(520, content.scrollHeight / 3);
    });
    await shot(page, "02-users-25-mid");

    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = content.scrollHeight;
    });
    await expect(page.getByTestId("issm-datatable-footer")).toBeInViewport();
    await shot(page, "03-users-25-bottom-pagination");

    await page.goto("/super-admin/data/admissions", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".issm-shell")).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    });
    await shot(page, "04-admissions-top");

    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = Math.min(520, content.scrollHeight / 2);
    });
    await shot(page, "05-admissions-scrolled");

    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("issm-datatable-scroll")).toBeVisible({ timeout: 60_000 });

    await page.getByTestId("issm-datatable-page-size").selectOption("10");
    await expect
      .poll(async () =>
        page.locator("[data-issm-datatable]").getAttribute("data-page-size"),
      )
      .toBe("10");
    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = content.scrollHeight;
    });
    await shot(page, "06-users-10-bottom");

    await page.getByTestId("issm-datatable-page-size").selectOption("50");
    await expect
      .poll(async () =>
        page.locator("[data-issm-datatable]").getAttribute("data-page-size"),
      )
      .toBe("50");
    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    });
    await shot(page, "07-users-50-top");
    await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = content.scrollHeight;
    });
    await shot(page, "08-users-50-bottom");

    const metrics = await page.evaluate(() => {
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      const scroll = document.querySelector(".issm-datatable__scroll") as HTMLElement | null;
      return {
        contentCanY: content ? content.scrollHeight > content.clientHeight + 1 : false,
        tableCanY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
        pageRows: Number(
          document.querySelector("[data-issm-datatable]")?.getAttribute("data-page-row-count") || 0,
        ),
      };
    });
    expect(metrics.tableCanY).toBeFalsy();
    expect(metrics.contentCanY).toBeTruthy();
    expect(metrics.pageRows).toBeGreaterThan(0);

    await logoutToGateway(page);
  });
});
