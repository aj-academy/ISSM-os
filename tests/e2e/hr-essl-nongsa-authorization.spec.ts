import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";

test.describe("Non-GSA roles cannot access HR company mapping", () => {
  test.beforeAll(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    expect(url).toMatch(new RegExp(QA));
    expect(url).not.toMatch(new RegExp(PROD));
  });

  test("Academics Admin is denied GSA HR workspace", async ({ page }) => {
    const admin = envCred(["DEV_ACADEMICS_ADMIN_EMAIL"], ["DEV_ACADEMICS_ADMIN_PASSWORD"]);
    test.skip(!admin.email || !admin.password, "Academics Admin QA identity unavailable");

    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email!,
      password: admin.password!,
    });
    await page.goto("/super-admin/hr");
    await expect(page).not.toHaveURL((url) => url.pathname === "/super-admin/hr", {
      timeout: 30_000,
    });
    await expect(page.getByRole("heading", { name: "Attendance CSV import" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save approved map" })).toHaveCount(0);
  });

  test("Faculty Coordinator is denied GSA HR workspace", async ({ page }) => {
    const coordinator = envCred(
      ["DEV_ACADEMICS_COORDINATOR_EMAIL", "SECURITY_E2E_COORDINATOR_A_EMAIL"],
      ["DEV_ACADEMICS_COORDINATOR_PASSWORD", "SECURITY_E2E_COORDINATOR_A_PASSWORD"],
    );
    test.skip(!coordinator.email || !coordinator.password, "Coordinator QA identity unavailable");

    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email!,
      password: coordinator.password!,
      role: "FACULTY_COORDINATOR",
    });
    await page.goto("/super-admin/hr");
    await expect(page).not.toHaveURL((url) => url.pathname === "/super-admin/hr", {
      timeout: 30_000,
    });
    await expect(page.getByRole("heading", { name: "Attendance CSV import" })).toHaveCount(0);
    await expect(page.getByLabel("Vendor company label")).toHaveCount(0);
  });

  test("Faculty is denied GSA HR workspace when credentials exist", async ({ page }) => {
    const faculty = envCred(
      ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
      [
        "DEV_ACADEMICS_FACULTY_PASSWORD",
        "SECURITY_E2E_FACULTY_A_PASSWORD",
        "E2E_FACULTY_A_PASSWORD",
      ],
    );
    test.skip(!faculty.email || !faculty.password, "Faculty QA identity password unavailable");

    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email!,
      password: faculty.password!,
      role: "FACULTY",
    });
    await page.goto("/super-admin/hr");
    await expect(page).not.toHaveURL((url) => url.pathname === "/super-admin/hr", {
      timeout: 30_000,
    });
    await expect(page.getByRole("button", { name: "Save approved map" })).toHaveCount(0);
  });
});
