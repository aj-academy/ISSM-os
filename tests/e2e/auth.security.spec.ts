import { expect, test } from "@playwright/test";

const protectedRoutes = [
  "/super-admin",
  "/super-admin/academic",
  "/super-admin/students",
  "/super-admin/faculty",
  "/super-admin/students/import",
  "/super-admin/faculty/import",
  "/super-admin/mappings",
  "/super-admin/scopes",
  "/super-admin/pending-mappings",
  "/super-admin/timetable",
  "/coordinator",
  "/coordinator/enrolments",
  "/coordinator/mappings",
  "/coordinator/timetable",
  "/faculty",
  "/faculty/profile",
  "/faculty/classes",
  "/faculty/timetable",
  "/student",
  "/student/profile",
  "/student/timetable",
];

test("AUTH-F01 unauthenticated user cannot enter any protected dashboard", async ({
  page,
}) => {
  test.setTimeout(60_000);
  for (const route of protectedRoutes) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/login/);
  }
});

test("AUTH-F11 no public self-registration can grant privileged roles", async ({
  page,
}) => {
  const registerResponse = await page.goto("/register");
  expect(registerResponse).not.toBeNull();
  expect(registerResponse?.status()).toBeGreaterThanOrEqual(400);

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Accounts are created by administrators only.")).toBeVisible();
  await expect(page.locator("select[name='role']")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /register|sign up/i })).toHaveCount(0);
});

test("login form does not reveal whether an email exists", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Official email").fill("nobody@example.com");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  if (await page.getByRole("alert").isVisible()) {
    await expect(page.getByRole("alert")).not.toContainText(/user not found/i);
    await expect(page.getByRole("alert")).not.toContainText(/no account/i);
  }
});
