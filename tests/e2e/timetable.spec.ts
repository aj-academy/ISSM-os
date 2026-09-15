import { expect, test } from "@playwright/test";

test("timetable routes stay protected", async ({ page }) => {
  for (const route of [
    "/academics/super-admin/timetable",
    "/academics/coordinator/timetable",
    "/academics/faculty/timetable",
    "/academics/student/timetable",
  ]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
  }
});

test("student timetable stays protected on a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/academics/student/timetable");
  await expect(page).toHaveURL(/\/login/);
});
