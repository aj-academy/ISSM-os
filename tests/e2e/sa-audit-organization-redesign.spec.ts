import { expect, test, type Page } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin, moduleLogin } from "../helpers/e2e-login";

function gsaCreds() {
  const email = firstEnv(
    "SECURITY_E2E_GSA_EMAIL",
    "DEV_GSA_EMAIL",
    "E2E_GLOBAL_SUPER_ADMIN_EMAIL",
    "E2E_SUPER_ADMIN_EMAIL",
  );
  const password = firstEnv(
    "SECURITY_E2E_GSA_PASSWORD",
    "DEV_GSA_PASSWORD",
    "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
    "E2E_SUPER_ADMIN_PASSWORD",
  );
  return { email, password };
}

async function loginGsa(page: Page) {
  const { email, password } = gsaCreds();
  test.skip(!email || !password, "GSA credentials not configured");
  await globalSuperAdminLogin(page, email!, password!);
  await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 45_000 });
}

async function assertNoProductConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    const text = String(error);
    if (/favicon/i.test(text)) return;
    errors.push(text);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (/favicon|Download the React DevTools|404 \(Not Found\)/i.test(text)) return;
      if (/hydration/i.test(text)) errors.push(`HYDRATION: ${text}`);
      else errors.push(text);
    }
  });
  return () => errors;
}

test.describe("Super Admin Phase D — Audit Trail + Organization", () => {
  test.describe.configure({ mode: "serial" });

  test("Audit Trail loads with categories, filters, URL state, and detail", async ({ page }) => {
    test.setTimeout(120_000);
    const collect = await assertNoProductConsoleErrors(page);
    await loginGsa(page);

    await page.goto("/super-admin/audit", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Audit Trail/i })).toBeVisible({
      timeout: 45_000,
    });
    await expect(
      page.getByText(/Review important activity across ISSM OS/i).first(),
    ).toBeVisible();
    await expect(page.getByRole("tab", { name: "All" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Super Admin" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Campus / Organization" })).toBeVisible();
    await expect(page.getByLabel("Search")).toBeVisible();
    await expect(page.getByTestId("data-table-pagination")).toBeVisible();

    await page
      .getByRole("tablist", { name: "Audit categories" })
      .getByRole("tab", { name: "Campus / Organization" })
      .click();
    await expect(page).toHaveURL(/category=CAMPUS/, { timeout: 15_000 });

    await page.goto("/super-admin/audit?category=SUPER_ADMIN&page=1", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("tab", { name: "Super Admin" })).toHaveAttribute(
      "aria-selected",
      "true",
      { timeout: 15_000 },
    );

    const view = page.getByRole("button", { name: /View audit details/i }).first();
    if (await view.isVisible().catch(() => false)) {
      await view.click();
      await expect(page.getByText(/Event code:/i)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/Actor/i).first()).toBeVisible();
    }

    // Phase A/B/C regression smoke
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("tab", { name: /All users|Students|Staff|Module Admins/i }).first(),
    ).toBeVisible({ timeout: 45_000 });
    await page.goto("/super-admin/data", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("data-workspace-nav")).toBeVisible({ timeout: 45_000 });
    await page.goto("/super-admin/roles", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Roles/i }).first()).toBeVisible({
      timeout: 45_000,
    });

    const errors = collect();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Organization catalogue + old campuses redirect", async ({ page }) => {
    test.setTimeout(90_000);
    const collect = await assertNoProductConsoleErrors(page);
    await loginGsa(page);

    await page.goto("/super-admin/organization", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /^Organization$/i })).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.getByText(/operational structure of ISSM OS/i).first()).toBeVisible();
    await expect(page.getByText(/operational\/security boundary/i).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Campuses" })).toBeVisible();

    const campusCard = page.locator("article").filter({ has: page.getByRole("heading", { level: 3 }) }).first();
    await expect(campusCard).toBeVisible();
    await campusCard.getByRole("button", { name: "View" }).click();
    await expect(page.getByRole("dialog", { name: /Campus details|Alagappa|Malaysian/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("Module administration")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/Manage in Users/i)).toBeVisible();

    await page.goto("/super-admin/campuses", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/super-admin\/organization/, { timeout: 20_000 });

    const errors = collect();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("mobile audit + organization remain usable", async ({ page }) => {
    test.setTimeout(60_000);
    await loginGsa(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/audit", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Search")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("tab", { name: "All" })).toBeVisible();
    await page.goto("/super-admin/organization", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Campuses" })).toBeVisible({
      timeout: 45_000,
    });
  });

  test("non-GSA cannot open Audit Trail or Organization", async ({ page }) => {
    test.setTimeout(60_000);
    const email = firstEnv("DEV_ADMISSIONS_ADMIN_EMAIL", "E2E_ADMISSIONS_ADMIN_EMAIL");
    const password = firstEnv(
      "DEV_ADMISSIONS_ADMIN_PASSWORD",
      "E2E_ADMISSIONS_ADMIN_PASSWORD",
    );
    test.skip(!email || !password, "Non-GSA credentials not configured");

    await moduleLogin(page, {
      path: "/admissions/login",
      email: email!,
      password: password!,
      role: "ADMISSIONS_ADMIN",
    });
    await page.waitForURL(/\/admissions/, { timeout: 45_000 }).catch(() => undefined);

    await page.goto("/super-admin/audit", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/unauthorized|login|admissions/i, { timeout: 20_000 });
    await page.goto("/super-admin/organization", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/unauthorized|login|admissions/i, { timeout: 20_000 });
  });
});
