import { expect, test, type Page } from "@playwright/test";
import {
  envCred,
  globalSuperAdminLogin,
  logoutToGateway,
  moduleLogin,
} from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

/**
 * Authenticated QA acceptance for scroll ownership on real module pages.
 * Project: wfjfqrhrvfxhtehipnwv only (enforced by playwright.config + env assert).
 */

const DESKTOP = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1280x720", width: 1280, height: 720 },
  { name: "1024x768", width: 1024, height: 768 },
] as const;

const TABLET_MOBILE = [
  { name: "768x1024", width: 768, height: 1024, allowDocY: true },
  { name: "390x844", width: 390, height: 844, allowDocY: true },
] as const;

type ScrollProbe = {
  docOverflowX: boolean;
  docOverflowY: boolean;
  docScrollLeft: number;
  docScrollTop: number;
  windowScrollX: number;
  windowScrollY: number;
  contentOverflowY: boolean;
  sidebarTop: number | null;
  scrollSel: string | null;
  tableClientH: number;
  tableCanScrollX: boolean;
  tableCanScrollY: boolean;
  tableScrollLeft: number;
  tableScrollTop: number;
  stickyHeaderVisible: boolean;
  hasShell: boolean;
};

async function assertQaProject() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  expect(url, "QA Supabase URL required").toMatch(/wfjfqrhrvfxhtehipnwv/);
  expect(url, "Production project forbidden").not.toMatch(/ulfpefapjpglqrqbmgxp/);
}

async function waitForShell(page: Page) {
  await expect(page.locator(".issm-shell")).toBeVisible({ timeout: 60_000 });
}

async function visit(page: Page, path: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.goto(path, { waitUntil: "domcontentloaded", timeout: 60_000 });
      return;
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(400);
    }
  }
  throw lastError;
}

async function probeScroll(page: Page): Promise<ScrollProbe> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const content = document.querySelector(".issm-content") as HTMLElement | null;
    const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
    const selectors = [
      ".issm-table-workspace .issm-datatable__scroll",
      ".issm-datatable__scroll",
      ".issm-table-wrap",
      ".academic-table-wrap",
    ];
    let scroll: HTMLElement | null = null;
    let scrollSel: string | null = null;
    for (const sel of selectors) {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (el) {
        scroll = el;
        scrollSel = sel;
        break;
      }
    }

    const thead = scroll?.querySelector("thead th") as HTMLElement | null;
    let stickyHeaderVisible = false;
    if (thead) {
      const r = thead.getBoundingClientRect();
      stickyHeaderVisible = r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
    }

    // Force-attempt document scroll; locked shells must remain at origin.
    window.scrollTo(99999, 99999);
    doc.scrollLeft = 99999;
    doc.scrollTop = 99999;
    body.scrollLeft = 99999;
    body.scrollTop = 99999;

    return {
      // Effective document scroll range after a forced scroll attempt (not raw scrollHeight quirks).
      docOverflowX: Math.max(doc.scrollLeft || 0, body.scrollLeft || 0, window.scrollX || 0) > 0,
      docOverflowY: Math.max(doc.scrollTop || 0, body.scrollTop || 0, window.scrollY || 0) > 0,
      docScrollLeft: Math.max(doc.scrollLeft || 0, body.scrollLeft || 0, window.scrollX || 0),
      docScrollTop: Math.max(doc.scrollTop || 0, body.scrollTop || 0, window.scrollY || 0),
      windowScrollX: window.scrollX,
      windowScrollY: window.scrollY,
      contentOverflowY: content ? content.scrollHeight > content.clientHeight + 1 : false,
      sidebarTop: sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null,
      scrollSel,
      tableClientH: scroll ? Math.round(scroll.clientHeight) : 0,
      tableCanScrollX: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false,
      tableCanScrollY: scroll ? scroll.scrollHeight > scroll.clientHeight + 1 : false,
      tableScrollLeft: scroll?.scrollLeft ?? 0,
      tableScrollTop: scroll?.scrollTop ?? 0,
      stickyHeaderVisible,
      hasShell: Boolean(document.querySelector(".issm-shell")),
    };
  });
}

async function exerciseTableScroll(page: Page) {
  return page.evaluate(() => {
    const selectors = [
      ".issm-table-workspace .issm-datatable__scroll",
      ".issm-datatable__scroll",
      ".issm-table-wrap",
      ".academic-table-wrap",
    ];
    let scroll: HTMLElement | null = null;
    for (const sel of selectors) {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (el) {
        scroll = el;
        break;
      }
    }
    if (!scroll) return { ok: false, scrollLeft: 0, scrollTop: 0, sidebarTopBefore: null, sidebarTopAfter: null };

    const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
    const sidebarTopBefore = sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null;
    const targetLeft = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    const targetTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
    scroll.scrollLeft = targetLeft;
    scroll.scrollTop = targetTop;
    const sidebarTopAfter = sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null;
    return {
      ok: true,
      scrollLeft: scroll.scrollLeft,
      scrollTop: scroll.scrollTop,
      targetLeft,
      targetTop,
      sidebarTopBefore,
      sidebarTopAfter,
      canX: scroll.scrollWidth > scroll.clientWidth + 1,
      canY: scroll.scrollHeight > scroll.clientHeight + 1,
    };
  });
}

async function assertDesktopTableWorkspace(page: Page, opts?: { requireWorkspace?: boolean }) {
  const before = await probeScroll(page);
  expect(before.hasShell, "authenticated shell must mount").toBeTruthy();
  expect(before.docOverflowX, "document must not scroll horizontally").toBeFalsy();
  expect(before.docScrollLeft).toBe(0);
  expect(before.docOverflowY, "document must not scroll vertically on desktop table pages").toBeFalsy();
  expect(before.docScrollTop).toBe(0);

  if (opts?.requireWorkspace) {
    expect(before.scrollSel).toContain("issm-datatable__scroll");
    expect(before.tableClientH).toBeGreaterThan(120);
  } else {
    expect(before.scrollSel, "table scroll container required").toBeTruthy();
  }

  const moved = await exerciseTableScroll(page);
  expect(moved.ok).toBeTruthy();
  if (moved.canX) {
    expect(moved.scrollLeft).toBeGreaterThan(0);
  }
  if (moved.canY) {
    expect(moved.scrollTop).toBeGreaterThan(0);
  }
  if (moved.sidebarTopBefore != null && moved.sidebarTopAfter != null) {
    expect(moved.sidebarTopAfter).toBe(moved.sidebarTopBefore);
  }

  const after = await probeScroll(page);
  expect(after.docOverflowX).toBeFalsy();
  expect(after.docScrollLeft).toBe(0);
  expect(after.docOverflowY).toBeFalsy();
  expect(after.docScrollTop).toBe(0);
  // Sticky thead is required for GSA datatable workspaces with vertical overflow.
  // Module list tables may use alternate header chrome; only enforce when scrolling Y.
  if (opts?.requireWorkspace && after.tableCanScrollY) {
    expect(after.stickyHeaderVisible).toBeTruthy();
  }
}

async function assertMobileNoHorizontalBleed(page: Page) {
  const probe = await probeScroll(page);
  expect(probe.docOverflowX, "mobile must not introduce horizontal document bleed").toBeFalsy();
  expect(probe.docScrollLeft).toBe(0);
}

test.describe("Authenticated table scroll acceptance (QA)", () => {
  // Independent module logins — do not abort later modules on an earlier flake.
  test.describe.configure({ timeout: 360_000 });

  test.beforeAll(async () => {
    await assertQaProject();
  });

  test("GSA Users / Access — content vertical scroll + responsive", async ({ page }) => {
    const gsa = envCred(
      ["DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
      ["DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
    );
    test.skip(!gsa.email || !gsa.password, "GSA credentials missing");

    await globalSuperAdminLogin(page, gsa.email, gsa.password, "/super-admin/users");
    await expect(page).toHaveURL(/\/super-admin\/users/, { timeout: 90_000 });
    await waitForShell(page);
    await expect(page.locator(".issm-users-directory")).toBeVisible({ timeout: 60_000 });

    for (const vp of DESKTOP) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await visit(page, "/super-admin/users");
      await waitForShell(page);
      await expect(page.locator(".issm-datatable__scroll")).toBeVisible({ timeout: 60_000 });

      const before = await probeScroll(page);
      expect(before.hasShell).toBeTruthy();
      expect(before.docOverflowX).toBeFalsy();
      expect(before.docOverflowY).toBeFalsy();
      expect(before.tableCanScrollY, "Users must not nest a vertical table scrollbar").toBeFalsy();
      expect(before.contentOverflowY, "main content owns Users vertical scroll").toBeTruthy();

      const sidebarBefore = before.sidebarTop;
      const contentMoved = await page.evaluate(() => {
        const content = document.querySelector(".issm-content") as HTMLElement | null;
        if (!content) return { ok: false, top: 0 };
        content.scrollTop = Math.min(480, Math.max(200, content.scrollHeight / 3));
        return { ok: true, top: content.scrollTop };
      });
      expect(contentMoved.ok).toBeTruthy();
      expect(contentMoved.top).toBeGreaterThan(0);

      const mid = await probeScroll(page);
      expect(mid.docOverflowX).toBeFalsy();
      expect(mid.sidebarTop).toBe(sidebarBefore);
      expect(mid.tableCanScrollY).toBeFalsy();

      await page.evaluate(() => {
        const content = document.querySelector(".issm-content") as HTMLElement | null;
        if (content) content.scrollTop = content.scrollHeight;
      });
      const bottom = await page.evaluate(() => {
        const footer = document.querySelector(".issm-datatable__footer") as HTMLElement | null;
        const lastRow = document.querySelector(
          '[data-testid="issm-datatable-row"]:last-child',
        ) as HTMLElement | null;
        return {
          footerVisible:
            footer != null &&
            footer.getBoundingClientRect().top < window.innerHeight &&
            footer.getBoundingClientRect().bottom > 0,
          footerTop: footer ? footer.getBoundingClientRect().top : null,
          lastRowBottom: lastRow ? lastRow.getBoundingClientRect().bottom : null,
        };
      });
      expect(bottom.footerVisible).toBeTruthy();
      if (bottom.footerTop != null && bottom.lastRowBottom != null) {
        expect(bottom.footerTop + 1).toBeGreaterThanOrEqual(bottom.lastRowBottom);
      }

      const xMoved = await exerciseTableScroll(page);
      expect(xMoved.ok).toBeTruthy();
      if (xMoved.canX) expect(xMoved.scrollLeft).toBeGreaterThan(0);
      expect(xMoved.canY).toBeFalsy();
      expect(xMoved.sidebarTopAfter).toBe(xMoved.sidebarTopBefore);

      const after = await probeScroll(page);
      expect(after.docOverflowX).toBeFalsy();
      expect(after.docOverflowY).toBeFalsy();
    }

    const collapse = page
      .locator(
        ".issm-academics-sidebar-toggle, button[aria-label*='Collapse'], button[aria-label*='collapse']",
      )
      .first();
    if (await collapse.isVisible().catch(() => false)) {
      await collapse.click();
      await page.waitForTimeout(400);
      const logo = page.locator(".issm-brand-logo").first();
      if (await logo.isVisible().catch(() => false)) {
        const box = await logo.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThan(24);
        expect(box?.height ?? 0).toBeGreaterThan(24);
        expect((box?.width ?? 0) / Math.max(box?.height ?? 1, 1)).toBeGreaterThan(0.9);
      }
    }

    for (const vp of TABLET_MOBILE) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await visit(page, "/super-admin/users");
      await waitForShell(page);
      await assertMobileNoHorizontalBleed(page);
    }

    await logoutToGateway(page);
  });

  test("Admissions representative tables", async ({ page }) => {
    const candidates = [
      envCred(["DEV_ADMISSIONS_COUNSELLOR_EMAIL"], ["DEV_ADMISSIONS_COUNSELLOR_PASSWORD"]),
      envCred(["DEV_ADMISSIONS_OFFICER_EMAIL"], ["DEV_ADMISSIONS_OFFICER_PASSWORD"]),
      envCred(["DEV_ADMISSIONS_ADMIN_EMAIL"], ["DEV_ADMISSIONS_ADMIN_PASSWORD"]),
    ].filter((c) => c.email && c.password);
    test.skip(candidates.length === 0, "Admissions credentials missing");

    let loggedIn = false;
    for (const admissions of candidates) {
      await moduleLogin(page, {
        path: "/admissions/login",
        email: admissions.email,
        password: admissions.password,
        role: "ADMISSIONS_ADMIN",
      });
      try {
        await expect(page).not.toHaveURL(/\/admissions\/login/, { timeout: 45_000 });
        loggedIn = true;
        break;
      } catch {
        /* try next approved QA identity */
      }
    }
    expect(loggedIn, "Admissions QA login must succeed").toBeTruthy();

    for (const path of ["/admissions/leads", "/admissions/applications", "/admissions/team"]) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await visit(page, path);
      if (page.url().includes("/login")) continue;
      await waitForShell(page);
      const hasTable =
        (await page.locator(".issm-table-wrap, .issm-datatable__scroll, .academic-table-wrap, table").count()) >
        0;
      if (!hasTable) continue;
      await assertDesktopTableWorkspace(page);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, "/admissions/leads");
    if (!page.url().includes("/login")) {
      await waitForShell(page);
      await assertMobileNoHorizontalBleed(page);
    }

    await logoutToGateway(page);
  });

  test("Academics representative tables", async ({ page }) => {
    const candidates = [
      envCred(["DEV_ACADEMICS_COORDINATOR_EMAIL"], ["DEV_ACADEMICS_COORDINATOR_PASSWORD"]),
      envCred(["DEV_ACADEMICS_ADMIN_EMAIL"], ["DEV_ACADEMICS_ADMIN_PASSWORD"]),
    ].filter((c) => c.email && c.password);
    test.skip(candidates.length === 0, "Academics credentials missing");

    let loggedIn = false;
    for (const academics of candidates) {
      await moduleLogin(page, {
        path: "/academics/login",
        email: academics.email,
        password: academics.password,
        role: "MODULE_ADMIN",
      });
      try {
        await expect(page).not.toHaveURL(/\/academics\/login/, { timeout: 45_000 });
        loggedIn = true;
        break;
      } catch {
        /* try next approved QA identity */
      }
    }
    expect(loggedIn, "Academics QA login must succeed").toBeTruthy();

    let academicsTablesChecked = 0;
    for (const path of [
      "/coordinator/enrolments",
      "/coordinator/attendance",
      "/coordinator/assessments",
      "/coordinator/marks",
      "/academics/admin/students",
      "/academics/admin/faculty",
      "/academics/admin/attendance",
      "/academics/admin/assessments",
    ]) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await visit(page, path);
      if (page.url().includes("/login")) continue;
      if ((await page.locator(".issm-shell").count()) === 0) continue;
      await waitForShell(page);
      const hasTable =
        (await page.locator(".issm-table-wrap, .issm-datatable__scroll, .academic-table-wrap, table").count()) >
        0;
      if (!hasTable) continue;
      await assertDesktopTableWorkspace(page);
      academicsTablesChecked += 1;
    }
    expect(academicsTablesChecked, "at least one Academics table workspace must be reachable").toBeGreaterThan(0);

    await logoutToGateway(page);
  });

  test("Placements representative tables", async ({ page }) => {
    const placement = envCred(
      ["DEV_PLACEMENTS_HEAD_EMAIL", "DEV_PLACEMENTS_COORDINATOR_EMAIL", "DEV_PLACEMENTS_ADMIN_EMAIL"],
      [
        "DEV_PLACEMENTS_HEAD_PASSWORD",
        "DEV_PLACEMENTS_COORDINATOR_PASSWORD",
        "DEV_PLACEMENTS_ADMIN_PASSWORD",
      ],
    );
    test.skip(!placement.email || !placement.password, "Placements credentials missing");

    await moduleLogin(page, {
      path: "/placements/login",
      email: placement.email,
      password: placement.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/placements\/login/, { timeout: 90_000 });

    for (const path of [
      "/placements/companies",
      "/placements/drives",
      "/placements/offers",
      "/placements/reports",
    ]) {
      await page.setViewportSize({ width: 1366, height: 768 });
      await visit(page, path);
      if (page.url().includes("/login")) continue;
      await waitForShell(page);
      const hasTable =
        (await page.locator(".issm-table-wrap, .issm-datatable__scroll, .academic-table-wrap, table").count()) >
        0;
      if (!hasTable) continue;
      await assertDesktopTableWorkspace(page);
    }

    await logoutToGateway(page);
  });
});
