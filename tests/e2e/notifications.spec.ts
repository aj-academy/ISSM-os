import { expect, test } from "@playwright/test";

const notificationRoutes = [
  "/academics/student/notifications",
  "/academics/faculty/notifications",
  "/academics/coordinator/notifications",
  "/academics/super-admin/notifications",
  "/academics/super-admin/delivery",
  "/academics/super-admin/email",
];

test("notification routes stay protected", async ({ page }) => {
  for (const route of notificationRoutes) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
  }
});

test("student login page does not expose delivery management", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("link", { name: /delivery/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /attendance/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /whatsapp/i })).toHaveCount(0);
});

test("unauthenticated delivery route is not a public admin page", async ({ page }) => {
  await page.goto("/academics/super-admin/delivery");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText(/failed deliveries/i)).toHaveCount(0);
});
