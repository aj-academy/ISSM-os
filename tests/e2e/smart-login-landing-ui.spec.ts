import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const VIEWPORTS = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1280x720", width: 1280, height: 720 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "375x667", width: 375, height: 667 },
] as const;

const shotDir = path.join("test-results", "smart-login-landing-ui");

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
    };
  });
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

async function assertDesktopLoginFitsViewport(page: Page) {
  const metrics = await page.evaluate(() => {
    const main = document.querySelector("main.issm-login");
    if (!main) return null;
    return {
      scrollHeight: main.scrollHeight,
      clientHeight: main.clientHeight,
      windowHeight: window.innerHeight,
    };
  });
  expect(metrics).not.toBeNull();
  // Allow 2px rounding; desktop should not need scroll for the compact login card.
  expect(metrics!.scrollHeight).toBeLessThanOrEqual(metrics!.clientHeight + 2);
}

test.describe("SMART LOGIN landing UI", () => {
  for (const viewport of VIEWPORTS) {
    test(`public landing ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "ISSM College OS" })).toBeVisible();
      await expect(page.getByRole("link", { name: /^Sign in$/i })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Academic Operations" })).toHaveCount(0);
      await expect(page.getByText(/Academic Operations/i)).toHaveCount(0);
      await expect(page.getByText(/^Admissions$/i)).toHaveCount(0);
      await expect(page.getByText(/^Placements$/i)).toHaveCount(0);
      await expect(
        page.getByText(/no role selection required/i),
      ).toHaveCount(0);
      await assertNoHorizontalOverflow(page);
      await page.screenshot({
        path: path.join(shotDir, `landing-${viewport.name}.png`),
        fullPage: true,
      });
    });

    test(`login ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/login");
      await expect(page.getByLabel(/Email or username|Official email/)).toBeVisible();
      await expect(page.getByLabel("Password")).toBeVisible();
      await expect(page.getByLabel("Sign in as")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Show|Hide/i })).toBeVisible();
      await assertNoHorizontalOverflow(page);
      if (viewport.width >= 1280 && viewport.height >= 720) {
        await assertDesktopLoginFitsViewport(page);
      }
      await page.screenshot({
        path: path.join(shotDir, `login-${viewport.name}.png`),
        fullPage: true,
      });
    });
  }

  test("main Sign in opens unified /login without a module chooser", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/");
    await page.getByRole("link", { name: /^Sign in$/i }).click();
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
    await expect(page.getByLabel("Email or username")).toBeVisible();
    await expect(page.getByLabel("Sign in as")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Academic Operations" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Admissions" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Placements" })).toHaveCount(0);
  });

  test("password show/hide and keyboard reach Sign in", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/login");
    await page.getByLabel(/Email or username|Official email/).fill("demo@issm.test");
    await page.getByLabel("Password").fill("not-a-real-password");
    await page.getByRole("button", { name: /^Show$/i }).click();
    await expect(page.getByLabel("Password")).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: /^Hide$/i }).click();
    await expect(page.getByLabel("Password")).toHaveAttribute("type", "password");
    await page.getByLabel("Password").press("Tab");
    await expect(page.getByRole("button", { name: /^Show$/i })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /Forgot password/i })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /^Sign in$/i })).toBeFocused();
  });
});

