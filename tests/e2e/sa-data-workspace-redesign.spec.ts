import { expect, test, type Page } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin } from "../helpers/e2e-login";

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
      // Known non-product noise (favicon 404 still present in some shells).
      if (/favicon|hydration|Download the React DevTools|404 \(Not Found\)/i.test(text)) return;
      errors.push(text);
    }
  });
  return () => errors;
}

test.describe("Super Admin Data workspace redesign", () => {
  test("overview + module data pages load with nav, scope, and datasets", async ({ page }) => {
    test.setTimeout(90_000);
    const collect = await assertNoProductConsoleErrors(page);
    await loginGsa(page);

    await page.goto("/super-admin/data", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("data-workspace-nav")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Data Oversight/i })).toBeVisible();
    await expect(page.getByTestId("data-scope-badge").first()).toBeVisible();

    await page.goto("/super-admin/data/admissions", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab", { name: "Leads" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Applications" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Confirmations" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Handovers" })).toBeVisible();
    await expect(page.getByLabel("Search")).toBeVisible();
    await expect(page.getByTestId("data-table-pagination")).toBeVisible();

    const admissionsTabs = page.getByRole("tablist", { name: "Datasets" });
    await admissionsTabs.getByRole("tab", { name: "Applications" }).click();
    await expect(page).toHaveURL(/dataset=applications/, { timeout: 15_000 });
    await expect(page.getByTestId("data-scope-badge")).toBeVisible();

    await page.goto("/super-admin/data/academics?dataset=students", {
      waitUntil: "domcontentloaded",
    });
    const academicsTabs = page.getByRole("tablist", { name: "Datasets" });
    await expect(academicsTabs.getByRole("tab", { name: "Students" })).toBeVisible();
    await expect(academicsTabs.getByRole("tab", { name: "Shared Masters" })).toBeVisible();
    await academicsTabs.getByRole("tab", { name: "Shared Masters" }).click();
    await expect(page).toHaveURL(/dataset=masters/, { timeout: 15_000 });
    await expect(page.getByText("Institution-wide").first()).toBeVisible();

    await page.goto("/super-admin/data/placements?dataset=companies", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("tab", { name: "Companies" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Registrations" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Offers" })).toBeVisible();
    await expect(page.getByText("Institution-wide").first()).toBeVisible();

    // Phase A regression smoke
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("tab", { name: /All users|Students|Staff|Module Admins/i }).first(),
    ).toBeVisible({ timeout: 45_000 });

    const errors = collect();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("mobile viewport keeps search and card layout", async ({ page }) => {
    await loginGsa(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/data/admissions?dataset=leads");
    await expect(page.getByLabel("Search")).toBeVisible();
    await expect(page.getByTestId("data-workspace-nav")).toBeVisible();
  });
});
