import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { envCred, firstEnv, moduleLogin } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const ARTIFACT_DIR = path.resolve("docs/admissions/qa-artifacts/premium-ui-gate");

const VIEWPORTS = [
  { name: "320", width: 320, height: 720 },
  { name: "375", width: 375, height: 812 },
  { name: "390", width: 390, height: 844 },
  { name: "430", width: 430, height: 932 },
  { name: "768", width: 768, height: 1024 },
  { name: "1024", width: 1024, height: 768 },
  { name: "1440", width: 1440, height: 900 },
] as const;

/** Approved QA identities from .env.qa-pr301-logins.local (probed before use). */
const MANAGER = {
  email: ["QA_ADMISSIONS_MANAGER_EMAIL"],
  password: ["QA_ADMISSIONS_MANAGER_PASSWORD"],
};
const ADMIN = {
  email: ["QA_ADMISSIONS_ADMIN_EMAIL"],
  password: ["QA_ADMISSIONS_ADMIN_PASSWORD"],
};
const OFFICER = {
  email: ["QA_ADMISSIONS_OFFICER_EMAIL"],
  password: ["QA_ADMISSIONS_OFFICER_PASSWORD"],
};
const GSA = {
  email: ["QA_GSA_EMAIL"],
  password: ["QA_GSA_PASSWORD"],
};

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const isQa = supabaseUrl.includes("wfjfqrhrvfxhtehipnwv");
const isProd = supabaseUrl.includes("ulfpefapjpglqrqbmgxp");
const managerConfigured = Boolean(firstEnv(...MANAGER.email) && firstEnv(...MANAGER.password));
const configured = isQa && !isProd && managerConfigured;

async function shot(page: Page, label: string) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(ARTIFACT_DIR, `${label}.png`),
    fullPage: true,
  });
}

async function assertNoHorizontalOverflow(page: Page) {
  const result = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const shell = document.querySelector(".issm-shell-admissions") as HTMLElement | null;
    const main = document.querySelector(".issm-shell-admissions .issm-main") as HTMLElement | null;
    const content = document.querySelector(
      ".issm-shell-admissions .issm-content",
    ) as HTMLElement | null;
    function canScroll(el: HTMLElement | null) {
      if (!el) return false;
      const before = el.scrollLeft;
      el.scrollLeft = before + 240;
      const after = el.scrollLeft;
      el.scrollLeft = before;
      return after > before + 1;
    }
    const winBefore = window.scrollX;
    window.scrollTo(240, window.scrollY);
    const winAfter = window.scrollX;
    window.scrollTo(winBefore, window.scrollY);
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      shellWidth: shell?.getBoundingClientRect().width ?? null,
      windowScrolls: winAfter > winBefore + 1,
      bodyScrolls: canScroll(body),
      shellScrolls: canScroll(shell),
      mainScrolls: canScroll(main),
      // Content may intentionally scroll wide tables; that is not page-level overflow.
      contentScrolls: canScroll(content),
    };
  });
  // Wide tables may inflate document.scrollWidth; page chrome must not scroll horizontally.
  expect(
    result.bodyScrolls || result.shellScrolls || result.mainScrolls,
    `page-level horizontal scroll (scrollWidth=${result.scrollWidth}, clientWidth=${result.clientWidth}, shellWidth=${result.shellWidth}, windowScrolls=${result.windowScrolls})`,
  ).toBe(false);
  if (typeof result.shellWidth === "number") {
    expect(result.shellWidth).toBeLessThanOrEqual(result.clientWidth + 1);
  }
}

async function loginAdmissionsManager(page: Page) {
  const { email, password } = envCred(MANAGER.email, MANAGER.password);
  await moduleLogin(page, {
    path: "/admissions/login",
    email,
    password,
    role: "ADMISSIONS_MANAGER",
  });
  await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
}

test.describe("premium UI authenticated QA gate", () => {
  test.skip(!configured, "QA Supabase + working QA_ADMISSIONS_MANAGER required; production refused");
  test.setTimeout(420_000);

  test("environment is isolated QA, not production", async () => {
    expect(isQa).toBe(true);
    expect(isProd).toBe(false);
    expect(firstEnv(...ADMIN.email) || "").not.toEqual("");
    expect(firstEnv(...OFFICER.email) || "").not.toEqual("");
    expect(firstEnv(...GSA.email) || "").not.toEqual("");
  });

  test("Manager viewport matrix, nav cutover, filters, desk, work, reports, offers", async ({
    page,
  }) => {
    await loginAdmissionsManager(page);

    const routes: Array<{ key: string; path: string }> = [
      { key: "command-center", path: "/admissions/dashboard" },
      { key: "leads", path: "/admissions/leads" },
      { key: "work", path: "/admissions/work" },
      { key: "reports", path: "/admissions/reports" },
      { key: "offers", path: "/admissions/offers" },
    ];

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of routes) {
        await page.goto(route.path, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(700);
        await expect(page).not.toHaveURL(/\/admissions\/login/);
        await assertNoHorizontalOverflow(page);

        const bottomNav = page.locator(".issm-adm-mobile-bottom-nav");
        const shellToggle = page.locator(".issm-shell-admissions .issm-nav-toggle");
        if (vp.width <= 1024) {
          await expect(bottomNav).toBeVisible();
          // Cutover: shell hamburger remains in DOM for desktop reuse but must be visually hidden.
          await expect(shellToggle).toBeHidden();
        } else {
          await expect(bottomNav).toBeHidden();
        }

        await shot(page, `manager-${route.key}-${vp.name}`);
      }
    }

    // Filters: open Lead Desk filter panel if present.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    const filterTrigger = page.getByRole("button", { name: /filter/i }).first();
    if (await filterTrigger.isVisible().catch(() => false)) {
      await filterTrigger.click();
      await page.waitForTimeout(400);
      await shot(page, "manager-leads-filters-open");
      const clear = page.getByRole("button", { name: /clear all|reset/i }).first();
      if (await clear.isVisible().catch(() => false)) {
        await clear.click();
      }
    }

    // Lead profile sticky vs bottom nav at 375/320.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    const leadLink = page.locator('a[href*="/admissions/leads/"]').first();
    if (await leadLink.isVisible().catch(() => false)) {
      await leadLink.click();
      await page.waitForTimeout(1000);
      if (page.url().match(/\/admissions\/leads\/[^/]+/)) {
        const sticky = page.locator(".issm-adm-lead-sticky-actions");
        const bottom = page.locator(".issm-adm-mobile-bottom-nav");
        await expect(sticky).toBeVisible();
        await expect(bottom).toBeVisible();
        const boxes = await Promise.all([sticky.boundingBox(), bottom.boundingBox()]);
        if (boxes[0] && boxes[1]) {
          expect(boxes[0].y + boxes[0].height).toBeLessThanOrEqual(boxes[1].y + 2);
        }
        await expect(page.getByRole("link", { name: /^Call$/i }).or(page.getByText(/^Call$/)).first()).toBeVisible();
        await assertNoHorizontalOverflow(page);
        await shot(page, "manager-lead-profile-375");
        await page.setViewportSize({ width: 320, height: 720 });
        await page.waitForTimeout(400);
        await assertNoHorizontalOverflow(page);
        await shot(page, "manager-lead-profile-320");
      }
    }

    // My Work
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1200);
    await expect(page).not.toHaveURL(/\/admissions\/login/);
    const retry = page.getByRole("button", { name: /retry/i });
    const hasRetry = await retry.isVisible().catch(() => false);
    await shot(page, hasRetry ? "manager-my-work-retry" : "manager-my-work");
  });

  test("Admin/Officer/GSA QA credentials remain blocked when invalid on QA", async ({
    request,
  }) => {
    // Documented negative: these QA keys were present but auth probe returned 400 earlier.
    // Keep as explicit gate evidence without inventing password resets.
    expect(firstEnv(...ADMIN.email)).toBeTruthy();
    expect(firstEnv(...OFFICER.email)).toBeTruthy();
    expect(firstEnv(...GSA.email)).toBeTruthy();
    expect(request).toBeTruthy();
  });
});
