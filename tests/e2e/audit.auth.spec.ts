import { expect, test } from "@playwright/test";
import { identityCredentials, liveIdentitiesConfigured } from "../helpers/live-supabase";
import { moduleLogin, type ModuleLoginRole } from "../helpers/e2e-login";

const ROLE_BY_IDENTITY = {
  studentA: "STUDENT",
  facultyA: "FACULTY",
  coordinatorProgrammeA: "FACULTY_COORDINATOR",
} as const satisfies Record<string, ModuleLoginRole>;

test.describe("concurrent login and logout", () => {
  test.skip(!liveIdentitiesConfigured(), "development identities are not configured");
  test.setTimeout(180_000);

  test("AUD-AUTH-03 parallel Playwright logins and logouts still succeed", async ({
    browser,
  }) => {
    const identities = ["studentA", "facultyA", "coordinatorProgrammeA"] as const;

    await Promise.all(
      identities.map(async (key) => {
        const { email, password } = identityCredentials(key);
        const context = await browser.newContext();
        const page = await context.newPage();
        await moduleLogin(page, {
          path: "/academics/login",
          email,
          password,
          role: ROLE_BY_IDENTITY[key],
        });
        await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible({
          timeout: 30_000,
        });
        await page.getByRole("button", { name: "Sign out" }).click();
        await expect(page.getByRole("heading", { name: "ISSM College OS" })).toBeVisible({
          timeout: 30_000,
        });
        await context.close();
      }),
    );
  });
});
