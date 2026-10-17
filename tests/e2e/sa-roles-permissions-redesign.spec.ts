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

test.describe("Super Admin Roles & Permissions redesign", () => {
  test("roles, matrix, modules tabs + redirects", async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      if (!/favicon/i.test(String(error))) errors.push(String(error));
    });
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      if (/favicon|hydration|404 \(Not Found\)|Download the React DevTools/i.test(text)) return;
      errors.push(text);
    });

    await loginGsa(page);

    await page.goto("/super-admin/roles", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Roles & Permissions/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Roles" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Permission Matrix" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Modules" })).toBeVisible();
    await expect(page.getByLabel("Search")).toBeVisible();

    await page.getByRole("tab", { name: "Permission Matrix" }).click();
    await expect(page).toHaveURL(/tab=permissions/);
    await expect(page.getByText(/Read-only Permission Matrix/i)).toBeVisible();
    await expect(page.getByText("Full").first()).toBeVisible();

    await page.getByRole("tab", { name: "Modules" }).click();
    await expect(page).toHaveURL(/tab=modules/);
    await expect(
      page.getByText(/Modules are the major functional areas of ISSM OS/i),
    ).toBeVisible();

    await page.goto("/super-admin/modules", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/super-admin\/roles\?tab=modules/);

    await page.goto("/super-admin/permissions", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/super-admin\/roles\?tab=permissions/);

    // Phase A smoke
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab").first()).toBeVisible({ timeout: 45_000 });

    // Phase B smoke
    await page.goto("/super-admin/data", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("data-workspace-nav")).toBeVisible();

    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("mobile roles cards remain readable", async ({ page }) => {
    await loginGsa(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/roles", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Search")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Modules" })).toBeVisible();
  });
});
